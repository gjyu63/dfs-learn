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
