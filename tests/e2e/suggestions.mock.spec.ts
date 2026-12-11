import { test, expect } from '@playwright/test';
import { rmSync } from 'node:fs';
import { serve, temp } from './server.ts';
import { create, snapshot } from './helpers.ts';

test('Three suggestions follow the viewed answer and reopen an existing branch', async ({
  page,
}) => {
  const home = temp(),
    app = await serve(home);
  const group = page.getByRole('group', { name: 'Suggested questions' });
  const buttons = group.getByRole('button');
  const revision = page.getByLabel('Answer revision');
  try {
    await page.goto(app.url);
    await create(page, 'Why use DFS?');
    await expect(buttons).toHaveCount(3);
    const original = await snapshot(page);
    expect(original.runs).toHaveLength(1);
    const first = original.revisions[0];
    await expect(buttons).toHaveText(first.suggestions!);
    await page.getByText('Regenerate', { exact: true }).click();
    await expect(revision.locator('option')).toHaveCount(2);
    const newer = (await snapshot(page)).revisions[1];
    expect(newer.suggestions).not.toEqual(first.suggestions);
    await expect(buttons).toHaveText(newer.suggestions!);
    await revision.selectOption(first.id);
    await expect(buttons).toHaveText(first.suggestions!);
    await buttons.first().click();
    await expect(page.locator('.article h1')).toHaveText(first.suggestions![0]);
    await expect(buttons).toHaveCount(3);
    const child = await snapshot(page);
    expect(child.nodes[1].suggestionRevisionId).toBe(first.id);
    expect(child.runs[2].contextManifest?.ancestors[0].revisionId).toBe(first.id);
    expect(child.runs).toHaveLength(3);
    await page.getByText('Parent', { exact: true }).click();
    await expect(revision).toHaveValue(first.id);
    await expect(buttons.first()).toContainText('Open');
    await buttons.first().click();
    await expect(page.locator('.article h1')).toHaveText(first.suggestions![0]);
    await page.reload();
    await expect(buttons).toHaveCount(3);
    expect((await snapshot(page)).runs).toHaveLength(3);
    page.once('dialog', (d) => d.accept());
    await page.getByTitle('Delete branch').click();
    await expect(buttons.first()).toContainText('Restore');
    await buttons.first().click();
    await expect(page.locator('.article h1')).toHaveText(first.suggestions![0]);
    const restored = await snapshot(page);
    expect(restored.activeNodeId).toBe(child.activeNodeId);
    expect(restored.runs).toHaveLength(3);
    expect(restored.nodes).toHaveLength(2);
    page.once('dialog', (d) => d.accept());
    await page.getByTitle('Delete branch').click();
    await page.getByText('Undo deletion', { exact: false }).click();
    await expect(page.locator('.article h1')).toHaveText(first.suggestions![0]);
    await page.getByText('Parent', { exact: true }).click();
    await expect(buttons.first()).toContainText('Open');
    await page.getByText('Synthesize', { exact: true }).click();
    await expect(revision.locator('option')).toHaveCount(3);
    await expect(buttons).toHaveCount(3);
    expect((await snapshot(page)).revisions[0]).toEqual(first);
  } finally {
    await app.stop();
    rmSync(home, { recursive: true });
  }
});
