import { claudeModels } from './models.ts';
import { execFile } from 'node:child_process';
import {
  accessSync,
  constants,
  mkdtempSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';
import { answer } from '../contracts/index.ts';
import { cliEnv, outputSchema, startCli, windows } from './cli-process.ts';
import type { AgentEvent, AgentProvider, GenerateRequest } from './index.ts';

const protections = [
  '--restricted',
  '--strict-mcp-config',
  '--no-session-persistence',
  '--disable-slash-commands',
  '--no-chrome',
];
const loginHint = 'Sign in to Claude Code with claude auth login, then check again.';

function executable(override?: string) {
  if (override && !isAbsolute(override)) throw Error('DFS_CLAUDE_BIN must be an absolute path.');
  const dirs = [...(process.env.PATH || '').split(delimiter), join(homedir(), '.local', 'bin')];
  const files = override
    ? [override]
    : dirs.filter(isAbsolute).map((d) => join(d, windows ? 'claude.exe' : 'claude'));
  for (const file of files) {
    try {
      const path = realpathSync.native(file);
      accessSync(path, constants.X_OK);
      if (statSync(path).isFile()) return path;
    } catch {}
  }
  throw Error('Install Claude Code or set DFS_CLAUDE_BIN to its executable.');
}

async function diagnose(override?: string) {
  const file = executable(override);
  async function check(args: string[], hint: string) {
    try {
      const { stdout } = await promisify(execFile)(file, args, {
        cwd: tmpdir(),
        env: cliEnv('claude'),
        timeout: 5000,
        maxBuffer: 256000,
        windowsHide: true,
      });
      return stdout.trim();
    } catch {
      throw Error(hint);
    }
  }
  const update = 'Update Claude Code to a version with restricted mode and structured output.';
  const version = await check(['--version'], update);
  const help = await check(['--help'], update);
  if (
    !/^\d+\.\d+\.\d+ \(Claude Code\)$/.test(version) ||
    ![
      ...protections,
      '--json-schema',
      '--permission-mode',
      '--tools',
      '--allowedTools',
      '--add-dir',
    ].every((flag) => help.includes(flag))
  )
    throw Error(update);
  const auth = await check(['--restricted', 'auth', 'status', '--json'], loginHint);
  try {
    if (JSON.parse(auth).loggedIn !== true) throw Error();
  } catch {
    throw Error(loginHint);
  }
  return { file, version };
}

function failure(text: string): Extract<AgentEvent, { type: 'failed' }> {
  if (/rate.limit|usage limit|quota|429/i.test(text))
    return {
      type: 'failed',
      code: 'quota',
      message: 'Claude usage limit reached. Try again later.',
    };
  if (/auth|log.?in|sign.?in|401/i.test(text))
    return { type: 'failed', code: 'auth', message: loginHint };
  return {
    type: 'failed',
    code: 'provider',
    message: 'Claude did not return a valid answer. Check the model and try again.',
  };
}

export class Claude implements AgentProvider {
  readonly id = 'claude';
  info?: Awaited<ReturnType<typeof diagnose>>;
  constructor(
    readonly home: string,
    readonly file?: string,
  ) {}
  async listModels() {
    return this.info ? claudeModels(this.info.file, protections) : [];
  }
  async checkAvailability() {
    try {
      this.info = await diagnose(this.file);
      return { available: true, detail: this.info.version };
    } catch (error) {
      this.info = undefined;
      return { available: false, detail: (error as Error).message };
    }
  }
  workspaceInstructions(root: string) {
    return (
      '\nUse this approved directory as the repository root. Resolve file paths relative to it for citations. Directory (JSON): ' +
      JSON.stringify(root)
    );
  }
  async *generate(request: GenerateRequest, signal: AbortSignal): AsyncIterable<AgentEvent> {
    if (!this.info) {
      const check = await this.checkAvailability();
      if (!check.available) {
        yield { type: 'failed', code: 'unavailable', message: check.detail };
        return;
      }
    }
    if (signal.aborted) {
      yield { type: 'cancelled' };
      return;
    }
    const info = this.info!;
    const dir = mkdtempSync(join(this.home, 'dfs-claude-run-'));
    try {
      writeFileSync(join(dir, '.dfs-owned'), request.runId, { flag: 'wx' });
      // Start away from project configuration. Only approved projects get read tools.
      const root = request.workspacePath;
      const args = [
        '--print',
        ...protections,
        '--permission-mode',
        'dontAsk',
        '--settings',
        JSON.stringify({ disableAllHooks: true, autoMemoryEnabled: false }),
        '--tools',
        root ? 'Read,Glob,Grep' : '',
        ...(root ? ['--allowedTools', 'Read,Glob,Grep', '--add-dir', root] : []),
        '--output-format',
        'json',
        '--json-schema',
        outputSchema(request.suggestionsOnly),
        ...(request.modelId ? ['--model', request.modelId] : []),
        ...(request.reasoningEffort ? ['--effort', request.reasoningEffort] : []),
      ];
      const command = startCli(info.file, args, dir, cliEnv('claude'), request.prompt, signal);
      const { proc } = command;
      if (proc.pid === undefined) {
        await command.finish();
        yield {
          type: 'failed',
          code: 'unavailable',
          message: 'Cannot start Claude Code. Check the executable.',
        };
        return;
      }
      let output = '',
        ok = false;
      try {
        yield {
          type: 'started',
          process: { pid: proc.pid, executable: info.file, version: info.version },
        };
        yield { type: 'progress', message: 'Preparing explanation' };
        for await (const chunk of proc.stdout) {
          output += chunk;
          if (output.length > 2000000) throw Error();
        }
      } catch {
        command.stop();
        output = '';
      } finally {
        ok = await command.finish();
      }
      if (signal.aborted) {
        yield { type: 'cancelled' };
        return;
      }
      if (!ok) {
        yield failure(command.diagnostic() + output.slice(-4096));
        return;
      }
      const result = JSON.parse(output);
      if (result.type !== 'result' || result.subtype !== 'success' || result.is_error !== false) {
        yield failure(String(result.result));
        return;
      }
      const usage =
        Number.isSafeInteger(result.usage?.input_tokens) &&
        Number.isSafeInteger(result.usage?.output_tokens)
          ? { inputTokens: result.usage.input_tokens, outputTokens: result.usage.output_tokens }
          : undefined;
      if (request.suggestionsOnly)
        yield {
          type: 'suggested',
          ...answer.pick({ suggestions: true }).parse(result.structured_output),
          usage,
        };
      else yield { type: 'completed', answer: answer.parse(result.structured_output), usage };
    } catch {
      yield failure('');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
}
