import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, realpathSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { temp } from '../e2e/server.ts';

export function fixture() {
  const root = realpathSync(temp());
  const marker = 'DFS_LIVE_' + randomBytes(12).toString('hex');
  const multiplier = 7;
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
      cwd: root,
      env: {
        PATH: process.env.PATH,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_OPTIONAL_LOCKS: '0',
      },
      encoding: 'utf8',
    });
  git('init', '-q', '--template=');
  mkdirSync(resolve(root, 'src'));
  writeFileSync(resolve(root, 'README.md'), 'A small numeric service.\n');
  writeFileSync(
    resolve(root, 'src/policy.ts'),
    `export const POLICY_MARKER = '${marker}';
export function applyPolicy(value: number): number {
  return Math.max(0, value) * ${multiplier};
}
`,
  );
  writeFileSync(
    resolve(root, 'src/service.ts'),
    "import { applyPolicy } from './policy';\nexport function service(value: number) {\n  return applyPolicy(value);\n}\n",
  );
  writeFileSync(resolve(root, 'src/formatting.ts'), 'export const format = String;\n');
  git('add', '.');
  git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.invalid',
    'commit',
    '-qm',
    'Initial',
  );
  const state = () => ({
    status: git('status', '--porcelain', '--untracked-files=all'),
    head: git('rev-parse', 'HEAD'),
    hashes: readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile() && !f.parentPath.includes('/.git'))
      .map((f) => [
        f.name,
        createHash('sha256')
          .update(readFileSync(resolve(f.parentPath, f.name)))
          .digest('hex'),
      ])
      .sort(),
  });
  return {
    root,
    marker,
    multiplier,
    state,
    initial: state(),
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}
