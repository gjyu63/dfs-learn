import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  writeFileSync,
  mkdirSync,
  realpathSync,
  readFileSync,
  rmSync,
  statSync,
  accessSync,
  constants,
} from 'node:fs';
import { basename, dirname, join, delimiter, resolve, isAbsolute } from 'node:path';
import { tmpdir } from 'node:os';
import { answer } from '../contracts/index.ts';
import type { AgentProvider, GenerateRequest, AgentEvent } from './index.ts';

const flags = [
  '--ask-for-approval',
  'never',
  'exec',
  '--json',
  '--ephemeral',
  '--sandbox',
  'read-only',
  '--skip-git-repo-check',
  '--ignore-user-config',
  '--ignore-rules',
  '--disable',
  'hooks',
  '--disable',
  'apps',
  '--disable',
  'plugins',
  '--disable',
  'multi_agent',
  '-c',
  'web_search="disabled"',
  '-c',
  'mcp_servers={}',
];
const windows = process.platform === 'win32';
const env = () =>
  Object.fromEntries([
    ['PATH', (process.env.PATH || '').split(delimiter).filter(isAbsolute).join(delimiter)],
    ...[
      'HOME',
      'TMPDIR',
      'LANG',
      'USER',
      'CODEX_HOME',
      'SSL_CERT_FILE',
      ...(windows
        ? [
            'SystemRoot',
            'USERPROFILE',
            'APPDATA',
            'LOCALAPPDATA',
            'TEMP',
            'TMP',
            'USERNAME',
            'COMSPEC',
            'PATHEXT',
            'ProgramFiles',
            'ProgramData',
          ]
        : []),
    ].flatMap((key) => (process.env[key] ? [[key, process.env[key]!]] : [])),
  ]);
// npm on Windows puts a .cmd shim on PATH. Resolve its native binary
// instead of interpreting a shell script or passing model arguments to cmd.
function windowsExecutables(dir: string) {
  const paths = [join(dir, 'codex.exe')];
  const arch = process.arch;
  if (arch !== 'arm64' && arch !== 'x64') return paths;
  if (!existsSync(join(dir, 'codex.cmd'))) return paths;
  const modules = basename(dir) === '.bin' ? dirname(dir) : join(dir, 'node_modules');
  const platform = arch === 'arm64' ? 'aarch64' : 'x86_64';
  for (const base of [join(modules, '@openai', 'codex', 'node_modules'), modules]) {
    paths.push(
      join(
        base,
        '@openai',
        'codex-win32-' + arch,
        'vendor',
        platform + '-pc-windows-msvc',
        'bin',
        'codex.exe',
      ),
    );
  }
  return paths;
}
export function executable() {
  for (const dir of (process.env.PATH || '').split(delimiter)) {
    if (!isAbsolute(dir)) continue;
    for (const candidate of windows ? windowsExecutables(dir) : [join(dir, 'codex')]) {
      try {
        const path = realpathSync(candidate);
        accessSync(path, constants.X_OK);
        if (statSync(path).isFile()) return path;
      } catch {}
    }
  }
  throw Error('Install Codex CLI and add codex to PATH.');
}
export function diagnose(candidate = executable()) {
  if (!isAbsolute(candidate)) throw Error('DFS_CODEX_BIN must be an absolute executable path.');
  let file: string;
  try {
    file = realpathSync(candidate);
    accessSync(file, constants.X_OK);
  } catch {
    throw Error('Codex executable is missing or not executable. Check DFS_CODEX_BIN.');
  }
  function check(args: string[], message: string) {
    const result = spawnSync(file, args, {
      env: env(),
      encoding: 'utf8',
      timeout: 5000,
      windowsHide: true,
      maxBuffer: 256000,
      cwd: tmpdir(),
    });
    if (result.status !== 0) throw Error(message);
    return result.stdout.trim();
  }
  const version = check(['--version'], 'Unable to run Codex CLI.');
  if (!/^codex-cli 0\.157\.\d+$/.test(version))
    throw Error('This build requires codex-cli 0.157.x.');
  const help = check(['exec', '--help'], 'Codex exec unavailable.');
  if (
    [
      ...flags.filter((x) => x.startsWith('--')).slice(1),
      '--output-last-message',
      '--output-schema',
    ].some((k) => !help.includes(k))
  )
    throw Error('Codex lacks required permissions or output flags.');
  check([...flags, '--version'], 'Unsupported read-only configuration.');
  check(['login', 'status'], 'Sign in with codex login and try again.');
  return { file, version };
}
function failure(text: string): Extract<AgentEvent, { type: 'failed' }> {
  const [code, message] = /quota|rate.limit|429|usage limit/i.test(text)
    ? ['quota', 'Codex usage limit reached. Check your plan or try later.']
    : /auth|login|401|unauthorized/i.test(text)
      ? ['auth', 'Check your login with codex login status.']
      : /context.window|too many tokens/i.test(text)
        ? ['context', 'Context limit reached. Shorten the question or reduce the prompt budget.']
        : /network|connection|dns|stream disconnected/i.test(text)
          ? ['network', 'Codex connection failed. Check network access.']
          : ['provider', 'Codex failed to return a valid answer. Check the model and run doctor.'];
  return { type: 'failed', code, message };
}
export class Codex implements AgentProvider {
  readonly id = 'codex';
  info?: ReturnType<typeof diagnose>;
  constructor(
    readonly home: string,
    readonly file?: string,
  ) {}
  async checkAvailability() {
    try {
      this.info = diagnose(this.file);
      return { available: true, detail: this.info.version };
    } catch (e) {
      return { available: false, detail: (e as Error).message };
    }
  }
  async *generate(request: GenerateRequest, signal: AbortSignal): AsyncIterable<AgentEvent> {
    if (!this.info) {
      const check = await this.checkAvailability();
      if (!check.available) {
        yield { type: 'failed', code: 'unavailable', message: check.detail! };
        return;
      }
    }
    if (signal.aborted) {
      yield { type: 'cancelled' };
      return;
    }
    const dir = mkdtempSync(join(this.home, 'dfs-codex-run-'));
    const out = join(dir, 'answer.json'),
      schema = join(dir, 'answer.schema.json'),
      empty = join(dir, 'empty');
    try {
      writeFileSync(join(dir, '.dfs-owned'), request.runId, { flag: 'wx' });
      mkdirSync(empty);
      const output = JSON.parse(
        readFileSync(resolve(import.meta.dirname, 'answer.schema.json'), 'utf8'),
      );
      if (request.suggestionsOnly) {
        output.required = ['suggestions'];
        output.properties = { suggestions: output.properties.suggestions };
      }
      writeFileSync(schema, JSON.stringify(output));
      const args = [
        ...flags,
        '--output-schema',
        schema,
        '--output-last-message',
        out,
        ...(request.modelId ? ['--model', request.modelId] : []),
        '-',
      ];
      const proc = spawn(this.info!.file, args, {
        cwd: request.workspacePath || empty,
        env: env(),
        shell: false,
        detached: !windows,
        windowsHide: true,
        stdio: 'pipe',
      });
      let diagnostic = '',
        size = 0,
        buffer = '',
        failed = false,
        done = false,
        stopping = false;
      let usage: { inputTokens: number; outputTokens: number } | undefined;
      const exit = new Promise<number | null>((resolve) => {
        proc.once('error', () => {
          failed = true;
        });
        proc.once('close', resolve);
      });
      if (proc.pid === undefined) {
        await exit;
        yield {
          type: 'failed',
          code: 'unavailable',
          message: 'Cannot start Codex. Check the executable and working directory.',
        };
        return;
      }
      const kill = (sig: NodeJS.Signals) => {
        if (!proc.pid) return;
        if (windows) {
          if (proc.exitCode !== null || proc.signalCode !== null) return;
          const result = spawnSync(
            join(process.env.SystemRoot!, 'System32', 'taskkill.exe'),
            ['/PID', String(proc.pid), '/T', '/F'],
            { windowsHide: true, timeout: 3000, stdio: 'ignore' },
          );
          if (result.status !== 0) proc.kill();
        } else {
          try {
            process.kill(-proc.pid, sig);
          } catch {}
        }
      };
      let timer: NodeJS.Timeout | undefined;
      const stop = () => {
        if (stopping) return;
        stopping = true;
        kill('SIGTERM');
        timer = setTimeout(() => kill('SIGKILL'), 500);
      };
      signal.addEventListener('abort', stop, { once: true });
      proc.stderr.setEncoding('utf8').on('data', (s) => {
        diagnostic = (diagnostic + s).slice(-4096);
      });
      proc.stdin.on('error', () => {
        failed = true;
      });
      proc.stdin.end(request.prompt);
      proc.stdout.setEncoding('utf8');
      try {
        yield {
          type: 'started',
          process: { pid: proc.pid, executable: this.info!.file, version: this.info!.version },
        };
        const decode = (line: string): AgentEvent | undefined => {
          if (!line.trim()) return;
          const event = JSON.parse(line);
          if (!event || typeof event.type !== 'string') throw Error();
          switch (event.type) {
            case 'thread.started':
              if (typeof event.thread_id === 'string' && /^[\w-]{1,100}$/.test(event.thread_id))
                return { type: 'started', providerThreadId: event.thread_id };
              break;
            case 'turn.started':
              return { type: 'progress', message: 'Preparing explanation' };
            case 'item.started':
              if (event.item?.type === 'command_execution')
                return { type: 'progress', message: 'Running a read-only command' };
              break;
            case 'turn.completed':
              if (done) throw Error();
              done = true;
              if (
                Number.isSafeInteger(event.usage?.input_tokens) &&
                Number.isSafeInteger(event.usage?.output_tokens)
              )
                usage = {
                  inputTokens: event.usage.input_tokens,
                  outputTokens: event.usage.output_tokens,
                };
              break;
            case 'error':
            case 'turn.failed':
              failed = true;
              diagnostic = line.slice(-4096);
              stop();
              break;
          }
        };
        for await (const chunk of proc.stdout) {
          size += chunk.length;
          if (size > 8000000) throw Error();
          buffer += chunk;
          let i;
          while ((i = buffer.indexOf('\n')) >= 0) {
            if (i > 1000000) throw Error();
            const event = decode(buffer.slice(0, i));
            buffer = buffer.slice(i + 1);
            if (event) yield event;
          }
          if (buffer.length > 1000000) throw Error();
        }
        if (buffer.trim()) decode(buffer);
      } catch {
        failed = true;
        stop();
      } finally {
        const code = await exit;
        signal.removeEventListener('abort', stop);
        if (timer) clearTimeout(timer);
        if (stopping) kill('SIGKILL');
        if (code !== 0) failed = true;
      }
      if (signal.aborted) {
        yield { type: 'cancelled' };
        return;
      }
      if (failed || !done) {
        yield failure(diagnostic);
        return;
      }
      if (statSync(out).size > 1000000) throw Error();
      const result = JSON.parse(readFileSync(out, 'utf8'));
      if (request.suggestionsOnly)
        yield { type: 'suggested', ...answer.pick({ suggestions: true }).parse(result), usage };
      else yield { type: 'completed', answer: answer.parse(result), usage };
    } catch {
      yield failure('');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
}
