import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
export const temp = () => mkdtempSync(join(tmpdir(), 'dfs-test-'));
export async function serve(home: string, env: NodeJS.ProcessEnv = {}) {
  const child = spawn(process.execPath, ['--import', 'tsx', 'apps/server/main.ts'], {
    env: {
      ...process.env,
      PORT: '0',
      DFS_PROVIDER: 'mock',
      DFS_CODEX_BIN: '',
      DFS_CLAUDE_BIN: join(home, 'no-claude'),
      DFS_AGENCY_BIN: join(home, 'no-agency'),
      DFS_LEARN_HOME: home,
      ...env,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const exit = once(child, 'exit');
  const url = await Promise.race([
    once(child.stdout, 'data').then(([s]) => s.toString().trim() as string),
    exit.then(() => {
      throw Error('Server failed');
    }),
  ]);
  return {
    url,
    async stop() {
      child.kill();
      await exit;
    },
  };
}
