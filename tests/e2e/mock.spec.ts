import { test, expect } from '@playwright/test';
import { rmSync } from 'node:fs';
import { serve, temp } from './server.ts';
test('authenticated local app loads', async ({ page }) => {
  const home = temp(),
    app = await serve(home);
  try {
    await page.goto(app.url);
    await expect(page.getByRole('heading', { name: 'DFS Learn' })).toBeVisible();
    await expect(page.getByText('mock provider ready')).toBeVisible();
    await page.reload();
    await expect(page.getByText('mock provider ready')).toBeVisible();
  } finally {
    await app.stop();
    rmSync(home, { recursive: true });
  }
});
