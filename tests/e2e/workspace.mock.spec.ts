import { expect, test } from '@playwright/test';
import { existsSync, mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { snapshot } from './helpers.ts';
import { serve, temp } from './server.ts';

test('Browse only visible subfolders of Home with a signed-in browser', async ({
  page,
  request,
}) => {
  const root = realpathSync(temp());
  const app = await serve(join(root, 'data'), { HOME: root });
  try {
    mkdirSync(join(root, 'dev'));
    mkdirSync(join(root, '.private'));
    writeFileSync(join(root, 'notes.txt'), 'private');
    symlinkSync('..', join(root, 'escape'));
    symlinkSync('dev', join(root, 'shortcut'));
    const origin = new URL(app.url).origin;
    const url = origin + '/api/v1/workspaces/browse';
    const options = (segments: string[]) => ({ headers: { Origin: origin }, data: { segments } });
    expect((await request.post(url, options([]))).status()).toBe(401);
    await page.goto(app.url);
    await expect(page.getByLabel('Root question')).toBeVisible();
    const alias = join(root, 'DATA');
    if (existsSync(alias)) {
      const result = await page.request.post(origin + '/api/v1/workspaces', {
        headers: { Origin: origin },
        data: { path: alias, approved: false },
      });
      expect(result.status()).toBe(400);
      expect((await result.json()).error).toContain('separate from DFS Learn data');
    }
    const browse = (...segments: string[]) => page.request.post(url, options(segments));
    expect(await (await browse()).json()).toEqual({
      path: root,
      folders: ['dev'],
      canSelect: false,
    });
    for (const name of [
      '.',
      '..',
      'dev/..',
      '/tmp',
      'escape',
      'shortcut',
      '.private',
      'data',
      'notes.txt',
    ])
      expect((await browse(name)).status(), name).toBe(400);
    expect(await (await browse('dev')).json()).toEqual({
      path: join(root, 'dev'),
      folders: [],
      canSelect: true,
    });
  } finally {
    await app.stop();
    rmSync(root, { recursive: true });
  }
});

test('Choose, approve, switch, reuse and clear a project without the CLI', async ({ page }) => {
  const root = realpathSync(temp());
  const first = join(root, 'dev', 'My project');
  const second = join(root, 'dev', 'Another');
  mkdirSync(first, { recursive: true });
  mkdirSync(second);
  const app = await serve(join(root, '.dfs-learn'), { HOME: root });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const field = page.getByLabel('Workspace path');
  const workspaces = () =>
    page.request.get(new URL('/api/v1/workspaces', app.url).href).then((r) => r.json());
  try {
    await page.goto(app.url);
    await page.getByLabel('Root question').fill('What does this project do?');
    await button('Choose folder').click();
    await button('dev').click();
    await page.getByLabel('Filter folders').fill('MY');
    await expect(button('Another')).toHaveCount(0);
    await button('My project').click();
    await expect(page.getByText('No subfolders to show.')).toBeVisible();
    await button('Use this folder').click();
    await expect(field).toHaveValue(first);
    await button('Choose folder').click();
    await button('dev').click();
    await page.getByTitle('Up one folder').click();
    await expect(button('dev')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(field).toHaveValue(first);
    page.once('dialog', (d) => d.dismiss());
    await button('Start learning').click();
    await expect(button('Start learning')).toBeEnabled();
    expect(await workspaces()).toEqual([]);
    expect(
      await (await page.request.get(new URL('/api/v1/sessions', app.url).href)).json(),
    ).toEqual([]);
    const prompts: string[] = [];
    page.on('dialog', (d) => {
      prompts.push(d.message());
      return d.accept();
    });
    await button('Start learning').click();
    await expect(page.locator('.directory')).toHaveText(first);
    await expect(page.locator('pre code').first()).toBeVisible();
    expect(prompts[0]).toContain(first);
    const original = await snapshot(page);
    expect(original.workspaceId).toBe((await workspaces())[0].id);
    const otherTab = await page.context().newPage();
    await otherTab.goto(page.url());
    await expect(otherTab.locator('.directory')).toHaveText(first);
    await otherTab.getByTitle('Session settings').click();
    await otherTab.getByLabel('Title', { exact: true }).fill('Updated in another tab');
    await page.getByTitle('Session settings').click();
    await button('Choose folder').click();
    await button('dev').click();
    await button('Another').click();
    await button('Use this folder').click();
    await expect(field).toHaveValue(second);
    await expect(page.locator('.directory')).toHaveText(first);
    await button('Save').click();
    await expect(page.locator('.directory')).toHaveText(second);
    expect(prompts[1]).toContain(second);
    const changed = await snapshot(page);
    expect(changed.workspaceId).toBe((await workspaces())[0].id);
    expect(changed.revisions[0].workspaceId).toBe(original.workspaceId);
    expect(changed.runs).toHaveLength(1);
    await otherTab.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(otherTab.locator('.directory')).toHaveText(second);
    expect((await snapshot(page)).workspaceId).toBe(changed.workspaceId);
    await otherTab.close();
    await page.getByTitle('Session settings').click();
    await page.getByTitle('Clear folder').click();
    await button('Save').click();
    await expect(page.locator('.directory')).toHaveCount(0);
    expect((await snapshot(page)).workspaceId).toBeNull();
    await button('New session').click();
    await button('Choose folder').click();
    await button(first).click();
    await expect(field).toHaveValue(first);
    await button('New session').click();
    await expect(field).toHaveValue('');
  } finally {
    await app.stop();
    rmSync(root, { recursive: true });
  }
});
