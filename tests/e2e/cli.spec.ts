import { test, expect } from '@playwright/test';
import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { serve, temp } from './server.ts';
import { snapshot, create } from './helpers.ts';
test('browser → server → controlled executable', async ({ page }) => {
  const home = temp(),
    app = await serve(home, {
      DFS_PROVIDER: 'codex',
      DFS_CODEX_BIN: resolve('tests/fixtures/codex.mjs'),
    });
  try {
    await page.goto(app.url);
    await create(page, 'ok');
    await expect(page.locator('article')).toHaveText('Fixture answer');
    const s = await snapshot(page);
    expect(s.runs[0].providerThreadId).toEqual('fake');
    expect(s.runs[0].usage?.outputTokens).toBe(5);
  } finally {
    await app.stop();
    rmSync(home, { recursive: true });
  }
});
import { execFileSync } from 'node:child_process';
test('doctor and preconfigured Codex launch use no generation before confirmation', async ({
  page,
}) => {
  const home = temp();
  const cli = (...args: string[]) =>
    execFileSync(process.execPath, [resolve('packages/cli/dfs-learn.mjs'), ...args], {
      env: {
        ...process.env,
        PORT: '0',
        DFS_CODEX_BIN: resolve('tests/fixtures/codex.mjs'),
        DFS_LEARN_HOME: home,
        DFS_PROVIDER: 'codex',
      },
      encoding: 'utf8',
      timeout: 10000,
    }).trim();
  try {
    expect(cli('doctor')).toContain('No model call made');
    const url = cli('open', '--provider', 'codex', '--no-browser', '--question', 'ready');
    await page.goto(url);
    await expect(page.getByLabel('Root question')).toHaveValue('ready');
    expect(
      await page.evaluate(async () => fetch('/api/v1/sessions').then((r) => r.json())),
    ).toEqual([]);
    await page.getByText('Start learning').click();
    await expect(page.locator('article')).toHaveText('Fixture answer');
    expect((await snapshot(page)).runs).toHaveLength(1);
  } finally {
    cli('stop');
    rmSync(home, { recursive: true, force: true });
  }
});

import { Store } from '../../apps/server/store.ts';
import { database } from '../../packages/learning-core/db.ts';
import { createSession, enqueue, finish } from '../../packages/learning-core/tree.ts';

test('Older answers can request three questions without rewriting the answer', async ({ page }) => {
  const home = temp();
  const s = createSession({ question: 'Original question', providerId: 'codex' });
  const run = enqueue(s, s.rootNodeId);
  run.state = 'running';
  finish(s, run, { markdown: 'Original explanation', sources: [] });
  const db = database(home);
  new Store(db).save(s);
  db.close();
  const app = await serve(home, {
    DFS_PROVIDER: 'codex',
    DFS_CODEX_BIN: resolve('tests/fixtures/codex.mjs'),
  });
  try {
    await page.goto(app.url);
    await expect(page.locator('article')).toHaveText('Original explanation');
    expect((await snapshot(page)).runs).toHaveLength(1);
    const group = page.getByRole('group', { name: 'Suggested questions' });
    await group.getByText('Suggest three follow-ups').click();
    await expect(group.getByRole('button')).toHaveCount(3);
    const updated = await snapshot(page);
    expect(updated.revisions).toEqual(s.revisions);
    expect(updated.runs).toHaveLength(2);
    expect(updated.runs[1].suggestionTarget).toBe(s.revisions[0].id);
    expect(updated.runs[1].workspaceId).toBeNull();
    await page.reload();
    await group.getByText('What is the first step?').click();
    await expect(page.locator('article')).toHaveText('Fixture answer');
    await expect(group.getByRole('button')).toHaveCount(3);
    const child = await snapshot(page);
    expect(child.runs).toHaveLength(3);
    expect(child.revisions[1].suggestions).toEqual(updated.runs[1].suggestions);
    expect(child.runs[2].contextManifest?.ancestors[0].revisionId).toBe(s.revisions[0].id);
  } finally {
    await app.stop();
    rmSync(home, { recursive: true });
  }
});
