import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { mkdtempSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { z } from 'zod';
import { question } from '../../packages/contracts/index.ts';

const launch = z.strictObject({
  question: question.optional(),
  workspace: z.string().min(1).max(4096).optional(),
  provider: z.enum(['codex', 'mock']),
});
type Pending = z.infer<typeof launch>;
export class Tickets {
  private pending = new Map<string, { expires: number; config?: Pending }>();
  issue(origin: string, config?: Pending) {
    for (const [key, item] of this.pending) if (item.expires < Date.now()) this.pending.delete(key);
    if (this.pending.size >= 64) throw Error('Too many pending launches');
    const key = randomBytes(32).toString('hex');
    this.pending.set(key, { expires: Date.now() + 600000, config });
    return origin + '/#' + key;
  }
  take(key: string) {
    const item = this.pending.get(key);
    this.pending.delete(key);
    if (!item || item.expires < Date.now()) return null;
    return { config: item.config };
  }
}
// Keep launch and stop off HTTP. Windows pipe names are discoverable, so
// require a separate token kept in the user's private data directory.
export function listenForLauncher(
  home: string,
  origin: string,
  provider: string,
  tickets: Tickets,
  ready: () => void,
  stop: () => void,
) {
  const dir = process.platform === 'win32' ? undefined : mkdtempSync('/tmp/dfs-learn-');
  const socket = dir
    ? join(dir, 'control')
    : '\\\\.\\pipe\\dfs-learn-' + randomBytes(16).toString('hex');
  const token = dir ? undefined : randomBytes(32).toString('hex');
  const file = join(home, 'launcher.json');
  const srv = createServer((client) => {
    client.setTimeout(3000, () => client.destroy());
    client.on('error', () => client.destroy());
    client.setEncoding('utf8');
    let buffer = '';
    client.on('data', (chunk) => {
      buffer += chunk;
      if (buffer.length > 64000) {
        client.destroy();
        return;
      }
      if (!buffer.includes('\n')) return;
      client.pause();
      try {
        const body = JSON.parse(buffer);
        if (token) {
          if (body.token !== token) return client.destroy();
          delete body.token;
        }
        if (body.stop === true) {
          client.end(JSON.stringify({ stopped: true }), stop);
          return;
        }
        const config = launch.parse(body);
        if (config.provider !== provider) {
          client.end(
            JSON.stringify({
              error:
                'A different provider is running. Stop it first or set a separate DFS_LEARN_HOME.',
            }),
          );
          return;
        }
        client.end(JSON.stringify({ url: tickets.issue(origin, config) }));
      } catch {
        client.end(
          JSON.stringify({ error: 'Invalid launch settings or too many pending launches.' }),
        );
      }
    });
  });
  srv.listen(socket, () => {
    const tmp = file + '.' + process.pid;
    writeFileSync(tmp, JSON.stringify({ socket, token }), { mode: 0o600, flag: 'wx' });
    renameSync(tmp, file);
    ready();
  });
  return () => {
    srv.close();
    rmSync(file, { force: true });
    if (dir) rmSync(dir, { force: true, recursive: true });
  };
}
