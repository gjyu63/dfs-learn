#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { spawn, spawnSync } from 'node:child_process';
import { createConnection } from 'node:net';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { homedir } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
const self = fileURLToPath(import.meta.url),
  root = resolve(import.meta.dirname, '../..');
const windows = process.platform === 'win32';
const home = resolve(process.env.DFS_LEARN_HOME || join(homedir(), '.dfs-learn'));
async function request(body) {
  const file = join(home, 'launcher.json');
  if (!existsSync(file)) return;
  const { socket, token } = JSON.parse(readFileSync(file, 'utf8'));
  if (windows) {
    if (!/^\\\\\.\\pipe\\dfs-learn-[a-f0-9]{32}$/.test(socket) || !/^[a-f0-9]{64}$/.test(token))
      throw Error('Invalid launcher descriptor');
    body = { ...body, token };
  } else {
    if (!/^\/tmp\/dfs-learn-[\w-]{6}\/control$/.test(socket))
      throw Error('Invalid launcher descriptor');
    const dir = resolve(socket, '..');
    if (!existsSync(dir)) return;
    const stat = statSync(dir);
    if (
      stat.uid !== process.getuid() ||
      stat.mode & 0o077 ||
      realpathSync(dir) !== join(realpathSync('/tmp'), dir.split('/').at(-1))
    )
      throw Error('Insecure launcher socket');
  }
  return new Promise((accept, reject) => {
    const client = createConnection(socket);
    let data = '';
    client.setTimeout(4000, () => client.destroy(Error('Server did not respond')));
    client.on('connect', () => client.write(JSON.stringify(body) + '\n'));
    client.on('data', (chunk) => (data += chunk));
    client.on('error', (e) => (['ENOENT', 'ECONNREFUSED'].includes(e.code) ? accept() : reject(e)));
    client.on('end', () => {
      try {
        const result = JSON.parse(data);
        if (result.error) reject(Error(result.error));
        else accept(result);
      } catch (e) {
        reject(e);
      }
    });
  });
}
async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      port: { type: 'string' },
      'no-browser': { type: 'boolean' },
      question: { type: 'string' },
      workspace: { type: 'string' },
      provider: { type: 'string' },
      help: { type: 'boolean' },
    },
  });
  const [command] = positionals;
  if (values.help || !command) {
    console.log(
      'dfs-learn doctor | serve [--port 0] [--no-browser] | open [--workspace PATH] [--question TEXT] [--provider codex|mock] [--no-browser] | stop',
    );
    return;
  }
  if (positionals.length !== 1 || !['open', 'serve', 'doctor', 'stop'].includes(command))
    throw Error('See dfs-learn --help.');
  if (command === 'stop') {
    const r = await request({ stop: true });
    console.log(r ? 'Stopping DFS Learn.' : 'No running instance.');
    return;
  }
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 24 || (major === 24 && minor < 15)) throw Error('Install Node.js 24.15 or newer.');
  if (!existsSync(join(root, 'node_modules', 'tsx')))
    throw Error('Run npm ci in the DFS Learn checkout.');
  if (!existsSync(join(root, 'apps/web/dist/index.html')))
    throw Error('Run npm run build in the DFS Learn checkout.');
  const provider = values.provider || process.env.DFS_PROVIDER || 'codex';
  if (!['mock', 'codex'].includes(provider)) throw Error('Choose codex or mock.');
  const port = Number(values.port ?? process.env.PORT ?? 0);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('Invalid port.');
  if (command === 'doctor' || command === 'serve') {
    await import('tsx/esm');
    if (command === 'doctor') {
      const { diagnose } = await import('../agent-providers/codex.ts');
      console.log('Node ' + process.version + ' · web build present');
      console.log(
        diagnose(process.env.DFS_CODEX_BIN || undefined).version +
          ' · required flags and login available. No model call made.',
      );
      return;
    }
    process.env.PORT = String(port);
    process.env.DFS_LEARN_HOME = home;
    process.env.DFS_PROVIDER = provider;
    await import('../../apps/server/main.ts');
    return;
  }
  const config = {
    provider,
    question: values.question,
    workspace: values.workspace === undefined ? undefined : realpathSync(resolve(values.workspace)),
  };
  if (config.workspace && !statSync(config.workspace).isDirectory())
    throw Error('Workspace must be a directory.');
  let result = await request(config);
  if (!result) {
    const child = spawn(
      process.execPath,
      [self, 'serve', '--no-browser', '--port', String(port), '--provider', provider],
      {
        cwd: root,
        stdio: 'ignore',
        detached: true,
        windowsHide: true,
        env: { ...process.env, DFS_LEARN_HOME: home },
      },
    );
    child.unref();
    for (let i = 0; i < 250 && !result; i++) {
      await sleep(100);
      result = await request(config);
      if (child.exitCode !== null && !result) break;
    }
  }
  if (!result)
    throw Error('Could not start DFS Learn. Run dfs-learn serve --no-browser to see diagnostics.');
  const url = new URL(result.url);
  if (!/^http:\/\/127\.0\.0\.1:\d+\/#[a-f0-9]{64}$/.test(url.href))
    throw Error('Invalid launch URL.');
  const res = await fetch(url.origin + '/health', {
    redirect: 'error',
    signal: AbortSignal.timeout(3000),
  });
  if (!res.ok || !(await res.json()).ready) throw Error('Server is not ready.');
  console.log(url.href);
  if (!values['no-browser'] && process.env.DFS_NO_BROWSER !== '1') {
    const options = { stdio: 'ignore', timeout: 5000, windowsHide: true };
    const opened = windows
      ? spawnSync(
          join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
          [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            'Start-Process -FilePath $env:DFS_LEARN_URL -ErrorAction Stop',
          ],
          { ...options, env: { ...process.env, DFS_LEARN_URL: url.href } },
        )
      : spawnSync(process.platform === 'darwin' ? 'open' : 'xdg-open', [url.href], options);
    if (opened.status !== 0) {
      console.error('Open the link above in your local browser.');
      process.exitCode = 1;
    }
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
