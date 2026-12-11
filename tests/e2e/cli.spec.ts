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
