import { test, expect, type Page } from '@playwright/test';
import { rmSync } from 'node:fs';
import { serve, temp } from './server.ts';
import type { Session } from '../../packages/contracts/index.ts';
import { snapshot, create } from './helpers.ts';
test('M01 M02 M04 M05 • explore, return, restore and restart', async ({ page }) => {
  const home = temp();
  let app = await serve(home);
  const click = async (name: string) => page.getByRole('button', { name, exact: true }).click();
  const heading = async (name: string) =>
    expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  const add = async (name: string) => {
    await page.getByLabel('Follow-up question').fill(name);
    await click('Add child');
    await heading(name);
  };
  page.on('dialog', (d) => d.accept());
  try {
    await page.goto(app.url);
    await create(page, 'Traversal');
    await expect(page.locator('.katex').first()).toBeVisible();
    await expect(page.locator('pre code')).toContainText('explore');
    for (let i = 1; i <= 5; i++) await add('Step ' + i);
    await expect(page.locator('nav button')).toHaveCount(6);
    await expect(page.locator('.frame path[stroke="#bdbbcc"]')).toHaveCount(5);
    await page.reload();
    await heading('Step 5');
    await app.stop();
    app = await serve(home);
    await page.goto(app.url);
    await heading('Step 5');
    await click('Resolve & return');
    await heading('Step 4');
    await click('Blackbox & return');
    await heading('Step 3');
    await page.locator('.node').filter({ hasText: 'Step 4' }).click();
    await click('Reopen');
    await expect(page.locator('.badge')).toHaveText('unresolved');
    await click('Parent');
    await heading('Step 3');
    await add('Sibling');
    await expect(page.locator('.node span')).toHaveText([
      'Traversal',
      'Step 1',
      'Step 2',
      'Step 3',
      'Step 4',
      'Step 5',
      'Sibling',
    ]);
    await page.locator('.node').filter({ hasText: 'Step 4' }).click();
    await page.getByTitle('Delete branch').click();
    await heading('Step 3');
    await expect(page.locator('.node')).toHaveCount(5);
    await page.getByText('Undo deletion', { exact: false }).click();
    await heading('Step 4');
    await expect(page.locator('.node')).toHaveCount(7);
    await page.locator('aside').getByText('Root').click();
    await heading('Traversal');
    const s = await snapshot(page);
    expect(s.runs).toHaveLength(7);
    expect(s.nodes[0].understanding).toBe('unresolved');
    expect(s.nodes[5].understanding).toBe('resolved');
  } finally {
    await app.stop();
    rmSync(home, { recursive: true });
  }
});
test('M08 • cancellation, timeout, failure and explicit retry', async ({ page }) => {
  const home = temp(),
    app = await serve(home, { DFS_MOCK_SCRIPT: 'ok,slow,slow,error,ok', DFS_TIMEOUT_MS: '1200' });
  try {
    await page.goto(app.url);
    await create(page, 'Resilience');
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
    await click('Regenerate');
    await click('Cancel');
    await expect(page.getByRole('status')).toHaveText('Cancelled');
    await click('Retry');
    await expect(page.getByRole('status')).toHaveText('Generation timed out.');
    await click('Retry');
    await expect(page.getByRole('status')).toHaveText('Sample failure');
    await expect(page.locator('article')).toContainText('depth-first');
    expect((await snapshot(page)).revisions).toHaveLength(1);
    await click('Retry');
    await expect(page.getByRole('status')).toHaveText('Completed');
    const s = await snapshot(page);
    expect(s.runs).toHaveLength(5);
    expect(s.revisions).toHaveLength(2);
  } finally {
    await app.stop();
    rmSync(home, { recursive: true });
  }
});
