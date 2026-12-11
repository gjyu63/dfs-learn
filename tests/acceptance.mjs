import { spawnSync } from 'node:child_process';
if (process.env.DFS_LEARN_LIVE !== '1' || (process.env.DFS_LEARN_MAX_LIVE_RUNS || '4') !== '4') {
  console.error(
    'BLOCKED. Full acceptance needs DFS_LEARN_LIVE=1 and four authorized live launches.',
  );
  process.exit(1);
}
const result = spawnSync('npm', ['run', 'test:e2e:live'], { stdio: 'inherit' });
process.exitCode = result.status ?? 1;
