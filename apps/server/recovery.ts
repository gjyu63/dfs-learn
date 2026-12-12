import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { readdirSync, rmSync, existsSync } from 'node:fs';
import { active, now } from '../../packages/learning-core/tree.ts';
import type { Store } from './store.ts';
// The OS releases this lock on exit, including crashes. Hold it throughout server life.
export function recover(home: string, store: Store) {
  const lock = new DatabaseSync(join(home, 'instance.sqlite'));
  try {
    lock.exec('BEGIN EXCLUSIVE');
  } catch {
    throw Error('DFS Learn is already running with this data directory.');
  }
  for (const row of store.list()) {
    const s = store.get(String(row.id));
    for (const r of s.runs) {
      if (r.process && !r.process.finishedAt) {
        try {
          process.kill(process.platform === 'win32' ? r.process.pid : -r.process.pid, 0);
          throw Error(
            'Previous model process is still running. Wait for it to exit before restarting.',
          );
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== 'ESRCH') throw e;
        }
      }
    }
    if (s.runs.some((r) => active(r) || (r.process && !r.process.finishedAt)))
      store.edit(s.id, (current) => {
        for (const r of current.runs) {
          if (r.process && !r.process.finishedAt) r.process.finishedAt = now();
          if (active(r))
            Object.assign(r, {
              state: 'interrupted',
              finishedAt: now(),
              message: 'Interrupted by restart. Retry when ready.',
            });
        }
      });
  }
  for (const name of readdirSync(home))
    if (
      /^dfs-(codex|claude|agency)-run-[a-zA-Z0-9]{6}$/.test(name) &&
      existsSync(join(home, name, '.dfs-owned'))
    )
      rmSync(join(home, name), { force: true, recursive: true });
  return lock;
}
