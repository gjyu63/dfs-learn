import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, symlinkSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { excerpt } from '../../packages/learning-core/source-files.ts';
import { fixture } from '../fixtures/repo.ts';
test('source validation refuses escapes, credentials, binaries and excess bounds', () => {
  const repo = fixture();
  try {
    const read = (relativePath: string, startLine = 1, endLine = 1) =>
      excerpt(repo.root, { relativePath, startLine, endLine });
    assert(read('src/policy.ts').lines[0].includes(repo.marker));
    writeFileSync(join(repo.root, 'large'), 'x'.repeat(530000));
    writeFileSync(join(repo.root, 'binary'), Buffer.from([0, 0]));
    writeFileSync(join(repo.root, '.env'), 'blocked');
    symlinkSync('/', '' + repo.root + '/link');
    for (const path of [
      'link/etc/passwd',
      'binary',
      'large',
      '.env',
      '/src/policy.ts',
      'src/../README.md',
      '../src/policy.ts',
    ])
      assert.throws(() => read(path));
    assert.throws(() => read('src/policy.ts', 1, 5));
    assert.throws(() => read('src/policy.ts', 2, 1));
  } finally {
    repo.cleanup();
  }
});
