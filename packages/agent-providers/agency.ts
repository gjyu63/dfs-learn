import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { answer } from '../contracts/index.ts';
import { cliEnv, findCli, outputSchema, startCli, windows } from './cli-process.ts';
import type { AgentEvent, AgentProvider, GenerateRequest } from './index.ts';

const isolation = ['--no-aec', '--no-default-mcps', '--no-config-plugins', '--profile-only'];
const engine = [
  '--silent',
  '--output-format',
  'json',
  '--stream',
  'off',
  '--no-color',
  '--no-custom-instructions',
  '--disable-builtin-mcps',
  '--no-ask-user',
  '--trust-folder',
  '--disallow-temp-dir',
  '--sync-session=off',
];
const env = () => ({
  ...cliEnv('agency'),
  COPILOT_AUTO_UPDATE: 'false',
  COPILOT_PLUGIN_DIR_ONLY: 'true',
  AGENCY_SESSION_CATEGORIZATION_DISABLED: '1',
});

function outsideCheckout(dir: string) {
  for (let p = realpathSync.native(dir); ; p = dirname(p)) {
    if (existsSync(join(p, '.git'))) return false;
    if (p === dirname(p)) return true;
  }
}

function installedEngine(override?: string) {
  const cache = join(homedir(), '.copilot-cli');
  const wanted = process.env.AGENCY_COPILOT_VERSION;
  const hint =
    'Run agency cp in a terminal to install Copilot, or set AGENCY_COPILOT_PATH to its absolute executable path.';
  try {
    if (override) {
      if (!isAbsolute(override)) throw Error();
      return findCli('copilot', override);
    }
    const versions = readdirSync(cache, { withFileTypes: true })
      .filter(
        (e) => e.isDirectory() && (wanted ? e.name === wanted : /^\d+\.\d+\.\d+$/.test(e.name)),
      )
      .map((e) => e.name)
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
    for (const version of versions) {
      const path = join(cache, version, windows ? 'copilot.exe' : 'copilot');
      if (existsSync(path)) return findCli('copilot', path);
    }
  } catch {
    throw Error(hint);
  }
  throw Error(hint);
}

async function diagnose(override?: string, engineOverride?: string) {
  const file = findCli('agency', override);
  const copilot = installedEngine(engineOverride);
  const check = (args: string[]) =>
    promisify(execFile)(file, args, {
      cwd: tmpdir(),
      env: env(),
      timeout: 5000,
      windowsHide: true,
      maxBuffer: 256000,
    });
  const hint = 'Update Agency CLI to a version with headless Copilot and tool restrictions.';
  try {
    const { stdout } = await check(['--version']);
    const version = /^agency [\w.-]+/im.exec(stdout)?.[0];
    const { stdout: wrapperHelp } = await check(['cp', '--help']);
    if (!version || !isolation.every((f) => wrapperHelp.includes(f))) throw Error();
    const { stdout: help } = await check([
      'cp',
      '--copilot-path',
      copilot,
      ...isolation.slice(0, -1),
      '--',
      '--help',
    ]);
    if (
      ![
        ...engine.filter((s) => s.startsWith('--')).map((s) => s.split('=')[0]),
        '--available-tools',
        '--excluded-tools',
        '--allow-tool',
        '--deny-tool',
        '--model',
        '--additional-mcp-config',
      ].every((f) => help.includes(f))
    )
      throw Error();
    return { file, version, copilot };
  } catch {
    throw Error(hint);
  }
}

function failure(text: string): Extract<AgentEvent, { type: 'failed' }> {
  if (/quota|rate.limit|usage limit|429/i.test(text))
    return { type: 'failed', code: 'quota', message: 'Agency CP usage limit reached. Try later.' };
  if (/authenticat|not.logged.in|log.?in required|sign.?in|401/i.test(text))
    return {
      type: 'failed',
      code: 'auth',
      message: 'Sign in with agency cp in a terminal, then retry.',
    };
  return {
    type: 'failed',
    code: 'provider',
    message: 'Agency CP did not return a valid answer. Check the model and try again.',
  };
}

export class Agency implements AgentProvider {
  readonly id = 'agency';
  info?: Awaited<ReturnType<typeof diagnose>>;
  constructor(
    readonly home: string,
    readonly file?: string,
    readonly engineFile = process.env.AGENCY_COPILOT_PATH,
  ) {}

  async checkAvailability() {
    try {
      this.info = await diagnose(this.file, this.engineFile);
      return { available: true, detail: this.info.version };
    } catch (error) {
      this.info = undefined;
      return { available: false, detail: (error as Error).message };
    }
  }

  workspaceInstructions() {
    return '\nUse the DFS workspace read and list tools for the approved repository. Give them repository-relative paths, such as src/policy.ts. Cite the numbered lines they return.';
  }

  async *generate(request: GenerateRequest, signal: AbortSignal): AsyncIterable<AgentEvent> {
    if (!this.info) {
      const status = await this.checkAvailability();
      if (!status.available) {
        yield { type: 'failed', code: 'unavailable', message: status.detail };
        return;
      }
    }
    if (signal.aborted) {
      yield { type: 'cancelled' };
      return;
    }
    if (!outsideCheckout(this.home)) {
      yield {
        type: 'failed',
        code: 'workspace',
        message: 'Move DFS_LEARN_HOME outside any Git checkout before using Agency CP.',
      };
      return;
    }
    const root = request.suggestionsOnly ? null : request.workspacePath;
    const info = this.info!;
    const dir = mkdtempSync(join(this.home, 'dfs-agency-run-'));
    try {
      writeFileSync(join(dir, '.dfs-owned'), request.runId, { flag: 'wx' });
      const profile = 'dfs-learn-' + randomUUID();
      writeFileSync(join(dir, 'agency.toml'), `[profiles.${profile}]\n`);
      const settings = join(dir, '.github', 'copilot');
      mkdirSync(settings, { recursive: true });
      const localSettings = JSON.stringify({
        disableAllHooks: true,
        extensions: { enabled: false },
      });
      writeFileSync(join(settings, 'settings.json'), localSettings);
      // Keep the user's inference profile unchanged. Only the read-only helper
      // sees the approved path; it is never trusted as engine configuration.
      const tools = request.bookUrl
        ? [
            '--additional-mcp-config',
            JSON.stringify({
              mcpServers: {
                dfs_book: {
                  type: 'http',
                  url: request.bookUrl,
                  tools: ['search_book', 'read_page'],
                },
              },
            }),
            '--available-tools=dfs_book-search_book,dfs_book-read_page',
            '--allow-tool=dfs_book(search_book)',
            '--allow-tool=dfs_book(read_page)',
          ]
        : root
          ? [
              '--additional-mcp-config',
              JSON.stringify({
                mcpServers: {
                  dfs_workspace: {
                    type: 'stdio',
                    command: process.execPath,
                    cwd: dir,
                    args: [
                      '--import',
                      import.meta.resolve('tsx'),
                      fileURLToPath(new URL('./workspace-reader.ts', import.meta.url)),
                      root,
                    ],
                    tools: ['read', 'list'],
                  },
                },
              }),
              '--available-tools=dfs_workspace-read,dfs_workspace-list',
              '--allow-tool=dfs_workspace(read)',
              '--allow-tool=dfs_workspace(list)',
            ]
          : ['--available-tools=view', '--excluded-tools=view', '--deny-tool=read'];
      const args = [
        'cp',
        '--copilot-path',
        info.copilot,
        ...isolation,
        profile,
        '--',
        ...engine,
        '--deny-tool=write',
        '--deny-tool=shell',
        ...tools,
        ...(request.modelId ? ['--model', request.modelId] : []),
      ];
      // Agency's own -p replaces the child's stdin. Copilot treats piped input as a headless turn.
      const prompt =
        'Return only a JSON object matching this schema, without code fences:\n' +
        outputSchema(request.suggestionsOnly) +
        '\n\n' +
        request.prompt;
      const command = startCli(info.file, args, dir, env(), prompt, signal);
      let buffer = '',
        content: string | undefined,
        finished = false,
        size = 0,
        valid = true;
      // Text mode wraps even inside JSON strings. Only a final assistant message
      // followed by a successful JSONL result is an answer, never a tool result or delta.
      const record = (line: string) => {
        if (!line.trim()) return;
        const event = JSON.parse(line);
        if (finished || typeof event?.type !== 'string' || event.type === 'session.error')
          throw Error();
        if (event.type === 'assistant.turn_start') content = undefined;
        if (event.type === 'assistant.message')
          content =
            !event.data?.toolRequests?.length && typeof event.data?.content === 'string'
              ? event.data.content
              : undefined;
        if (event.type === 'result') {
          if (event.exitCode !== 0 || !content) throw Error();
          finished = true;
        }
      };
      try {
        if (command.proc.pid !== undefined) {
          yield {
            type: 'started',
            process: { pid: command.proc.pid, executable: info.file, version: info.version },
          };
          yield { type: 'progress', message: 'Preparing explanation' };
        }
        for await (const chunk of command.proc.stdout) {
          size += chunk.length;
          if (size > 16_000_000) throw Error();
          buffer += chunk;
          let newline;
          while ((newline = buffer.indexOf('\n')) !== -1) {
            if (newline > 2_000_000) throw Error();
            record(buffer.slice(0, newline));
            buffer = buffer.slice(newline + 1);
          }
          if (buffer.length > 2_000_000) throw Error();
        }
        record(buffer);
      } catch {
        valid = false;
        command.stop();
      } finally {
        if (!(await command.finish())) valid = false;
      }
      if (signal.aborted) yield { type: 'cancelled' };
      else if (!valid || !finished || !content) yield failure(command.diagnostic());
      else {
        const data = JSON.parse(content);
        if (request.suggestionsOnly)
          yield { type: 'suggested', ...answer.pick({ suggestions: true }).parse(data) };
        else yield { type: 'completed', answer: answer.parse(data) };
      }
    } catch {
      yield failure('');
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
    }
  }
}
