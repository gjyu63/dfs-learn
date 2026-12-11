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
test('M03 M06 • anchored learning, synthesis and immutable revisions', async ({ page }) => {
  const home = temp(),
    app = await serve(home);
  try {
    await page.goto(app.url);
    await create(page, 'DFS');
    await page
      .locator('article strong')
      .first()
      .evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const sel = getSelection()!;
        sel.removeAllRanges();
        sel.addRange(range);
      });
    await page.getByText('Ask about this').click();
    await expect(page.locator('h1')).toContainText('depth-first search');
    await page.getByText('Resolve & return').click();
    await expect(page.locator('h1')).toHaveText('DFS');
    await expect.poll(() => page.evaluate(() => CSS.highlights.has('passage'))).toBeTruthy();
    await page.getByText('Synthesize').click();
    await expect(page.getByLabel('Answer revision').locator('option')).toHaveCount(2);
    const s = await snapshot(page);
    expect(s.runs[1].contextManifest?.anchor?.answerRevisionId).toBe(s.revisions[0].id);
    expect(s.runs[2].contextManifest?.children[0].revisionId).toBe(s.revisions[1].id);
    await page.getByText('View original answer').click();
    await expect(page.getByLabel('Answer revision')).toHaveValue(s.revisions[0].id);
    await page.getByText('Regenerate').click();
    await expect(page.getByLabel('Answer revision').locator('option')).toHaveCount(3);
    expect((await snapshot(page)).revisions[0]).toEqual(s.revisions[0]);
  } finally {
    await app.stop();
    rmSync(home, { recursive: true });
  }
});
test('M07 • SSE reconnect, cancellation in queue and recovery after interruption', async ({
  page,
}) => {
  const home = temp();
  let app = await serve(home, { DFS_MOCK_SCRIPT: 'slow' });
  try {
    await page.goto(app.url);
    await create(page, 'Waiting');
    await page.reload();
    await expect(page.getByText('Cancel')).toBeVisible();
    expect((await snapshot(page)).runs).toHaveLength(1);
    await page.getByLabel('Follow-up question').fill('In queue');
    await page.getByText('Add child').click();
    await expect(page.getByRole('status')).toHaveText('Queued');
    await page.getByText('Cancel').click();
    await expect(page.getByRole('status')).toHaveText('Cancelled');
    await page.getByText('Parent', { exact: true }).click();
    await expect(page.locator('h1')).toHaveText('Waiting');
    await app.stop();
    app = await serve(home);
    await page.goto(app.url);
    await expect(page.getByRole('status')).toContainText('Interrupted');
    const s = await snapshot(page);
    expect(s.runs.map((r) => r.state)).toEqual(['interrupted', 'cancelled']);
    expect(s.runs[1].startedAt).toBeNull();
    await page.getByText('Retry', { exact: true }).click();
    await expect(page.getByRole('status')).toHaveText('Completed');
    expect((await snapshot(page)).runs).toHaveLength(3);
  } finally {
    await app.stop();
    rmSync(home, { recursive: true });
  }
});
test('M10 • same-origin authentication, duplicate requests and inert HTML', async ({
  page,
  request,
}) => {
  const home = temp(),
    app = await serve(home, { DFS_MOCK_SCRIPT: 'html' });
  const url = new URL('/api/v1/sessions', app.url);
  try {
    expect(
      (await request.post(url.href, { headers: { Origin: url.origin }, data: {} })).status(),
    ).toBe(401);
    await page.goto(app.url);
    await page.getByLabel('Root question').waitFor();
    expect(
      (
        await page.request.post(url.href, { headers: { Origin: 'https://example.com' }, data: {} })
      ).status(),
    ).toBe(403);
    const key = crypto.randomUUID();
    const post = (question: string) =>
      page.request.post(url.href, {
        headers: { Origin: url.origin, 'Idempotency-Key': key },
        data: { question, providerId: 'mock' },
      });
    const [a, b] = await Promise.all([post('Safe'), post('Safe')]);
    expect(await a.json()).toEqual(await b.json());
    expect((await post('Changed')).status()).toBe(409);
    await page.reload();
    await expect(page.getByRole('status')).toHaveText('Completed');
    await expect(page.locator('article script,article img,article a')).toHaveCount(0);
    await expect(page.locator('article')).toContainText('link');
    const sessions = await (await page.request.get(url.href)).json();
    expect(sessions).toHaveLength(1);
    const s = await (await page.request.get(url.href + '/' + sessions[0].id)).json();
    expect(s.runs).toHaveLength(1);
  } finally {
    await app.stop();
    rmSync(home, { recursive: true });
  }
});
import { fixture } from '../fixtures/repo.ts';
import { symlinkSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
test('M09 • approve a folder, inspect and recheck references', async ({ page }) => {
  const home = temp(),
    repo = fixture(),
    app = await serve(home);
  symlinkSync(join(home, 'learning.sqlite'), join(repo.root, 'src/link.ts'));
  page.on('dialog', (d) => d.accept());
  try {
    await page.goto(app.url);
    await page.getByLabel('Workspace path').fill(repo.root);
    await create(page, 'A project');
    await expect(page.locator('.sources p')).toHaveCount(4);
    const button = page.getByRole('button', { name: /src\/policy.ts/ });
    await button.click();
    await expect(page.locator('.sources pre')).toContainText(repo.marker);
    const s = await snapshot(page);
    for (const i of [1, 2, 3, 4])
      expect(
        (
          await page.request.get(
            new URL('/api/v1/revisions/' + s.revisions[0].id + '/sources/' + i, app.url).href,
          )
        ).status(),
      ).toBe(400);
    appendFileSync(join(repo.root, 'src/policy.ts'), '// changed\n');
    await button.click();
    await expect(page.getByText(/Stale source/)).toBeVisible();
    await page.getByTitle('Session settings').click();
    await page.locator('.settings input[name=folder]').fill('');
    await page.getByText('Save', { exact: true }).click();
    await expect(page.locator('.directory')).toHaveCount(0);
    await button.click();
    await expect(page.locator('.sources pre')).toContainText(repo.marker);
  } finally {
    await app.stop();
    repo.cleanup();
    rmSync(home, { recursive: true });
  }
});
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
test('M11 • private launcher handoff, confirmation, reuse, replay and resume', async ({
  page,
  browser,
}) => {
  const repo = fixture(),
    home = temp();
  const cli = (...args: string[]) =>
    execFileSync(process.execPath, [resolve('packages/cli/dfs-learn.mjs'), ...args], {
      cwd: repo.root,
      env: { ...process.env, DFS_LEARN_HOME: home, DFS_PROVIDER: 'mock', PORT: '0' },
      encoding: 'utf8',
      timeout: 10000,
    }).trim();
  try {
    const q = 'Read $(echo untouched) & explain "why"?';
    const first = cli('open', '--question', q, '--workspace', '.', '--no-browser');
    expect(first).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/#\w{64}$/);
    await page.goto(first);
    await expect(page.getByLabel('Workspace path')).toHaveValue(repo.root);
    await expect(page.getByLabel('Root question')).toHaveValue(q);
    expect(page.url()).toEqual(new URL(first).origin + '/');
    const list = () => page.evaluate(async () => fetch('/api/v1/sessions').then((r) => r.json()));
    expect(await list()).toEqual([]);
    const replay = await browser.newPage();
    await replay.goto(first);
    await expect(replay.getByRole('alert')).toContainText('fresh link');
    await replay.close();
    page.once('dialog', (d) => d.dismiss());
    await page.getByText('Start learning').click();
    await expect(page.getByText('Start learning')).toBeEnabled();
    expect(await list()).toEqual([]);
    page.once('dialog', (d) => d.accept());
    await page.getByText('Start learning').click();
    await expect(page.getByRole('status')).toHaveText('Completed');
    const s = await snapshot(page);
    expect(s.runs).toHaveLength(1);
    const again = cli('open', '--no-browser');
    expect(again).not.toBe(first);
    expect(new URL(again).origin).toBe(new URL(first).origin);
    await page.goto(again);
    await expect(page).toHaveURL(new URL(again).origin + '/');
    await expect(page.locator('.article > h1')).toHaveText(q);
    expect((await snapshot(page)).runs).toHaveLength(1);
    const pending = cli('open', '--no-browser', '--question', 'Another lesson');
    await page.goto(pending);
    await expect(page.getByLabel('Root question')).toHaveValue('Another lesson');
    expect(await list()).toHaveLength(1);
    expect(repo.state()).toEqual(repo.initial);
  } finally {
    try {
      cli('stop');
    } finally {
      repo.cleanup();
      rmSync(home, { recursive: true, force: true });
    }
  }
});
