import { spawn, spawnSync } from 'node:child_process';
import { accessSync, constants, readFileSync, realpathSync, statSync } from 'node:fs';
import { delimiter, isAbsolute, join, resolve } from 'node:path';

export const windows = process.platform === 'win32';
export const cliEnv = (provider: 'codex' | 'claude' | 'agency') =>
  Object.fromEntries([
    ['PATH', (process.env.PATH || '').split(delimiter).filter(isAbsolute).join(delimiter)],
    ...[
      'HOME',
      'TMPDIR',
      'LANG',
      'USER',
      ...{ codex: ['CODEX_HOME'], claude: ['CLAUDE_CONFIG_DIR'], agency: [] }[provider],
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

export function findCli(name: string, override?: string, extraDirs: string[] = []) {
  const setting = `DFS_${name.toUpperCase()}_BIN`;
  if (override && !isAbsolute(override)) throw Error(`${setting} must be an absolute path.`);
  const dirs = [...(process.env.PATH || '').split(delimiter), ...extraDirs];
  const files = override
    ? [override]
    : dirs.filter(isAbsolute).map((dir) => join(dir, windows ? `${name}.exe` : name));
  for (const candidate of files) {
    try {
      const file = realpathSync.native(candidate);
      accessSync(file, constants.X_OK);
      if (statSync(file).isFile()) return file;
    } catch {
      // Continue searching the remaining absolute PATH entries.
    }
  }
  throw Error(`Install ${name} or set ${setting} to its executable.`);
}

export function outputSchema(suggestionsOnly = false) {
  const output = JSON.parse(
    readFileSync(resolve(import.meta.dirname, 'answer.schema.json'), 'utf8'),
  );
  if (suggestionsOnly) {
    output.required = ['suggestions'];
    output.properties = { suggestions: output.properties.suggestions };
  }
  return JSON.stringify(output);
}

// Providers parse their own stdout. Keep raw stderr private and bounded.
export function startCli(
  file: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  prompt: string,
  signal: AbortSignal,
) {
  const proc = spawn(file, args, {
    cwd,
    env,
    shell: false,
    detached: !windows,
    windowsHide: true,
    stdio: 'pipe',
  });
  let failed = false,
    stopping = false,
    diagnostic = '';
  const exit = new Promise<number | null>((resolve) => {
    proc.once('error', () => {
      failed = true;
    });
    proc.once('close', resolve);
  });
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
  proc.stdin.end(prompt);
  proc.stdout.setEncoding('utf8');
  return {
    proc,
    stop,
    diagnostic: () => diagnostic,
    async finish() {
      const code = await exit;
      signal.removeEventListener('abort', stop);
      if (timer) clearTimeout(timer);
      if (stopping) kill('SIGKILL');
      return code === 0 && !failed;
    },
  };
}
