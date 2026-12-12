import { test, expect, type Page } from '@playwright/test';
import { rmSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { serve, temp } from './server.ts';
import { snapshot } from './helpers.ts';

async function book(page: Page) {
  const doc = await page.context().newPage();
  await doc.setContent(
    '<style>@page{size:612pt 792pt;margin:60pt;}body{font:20pt Georgia} p{break-after:page}</style><h2>Reading together</h2><p>Every stack remembers its last item.</p><p>On page two queues work differently.</p><p>Here is the third page.</p>',
  );
  const buffer = await doc.pdf({ preferCSSPageSize: true });
  await doc.close();
  await page.getByText('Read a book').click();
  await page
    .getByLabel('PDF or EPUB book')
    .setInputFiles({ name: 'Stacks & queues – 例.pdf', mimeType: 'application/pdf', buffer });
  await page.getByText('Open book', { exact: true }).click();
  await expect(page.getByRole('button', { name: '1 / 3' })).toBeVisible();
  await expect(page.locator('.bookReader img').first()).toBeVisible();
  await expect
    .poll(() =>
      page
        .locator('.bookReader img')
        .first()
        .evaluate((el) => (el as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(10);
  return buffer;
}

test('Open a local PDF, navigate and resume after restart without running a provider', async ({
  page,
  request,
}) => {
  const home = temp();
  let app = await serve(home);
  try {
    await page.goto(app.url);
    const pdf = await book(page);
    const s = await snapshot(page);
    expect(s.runs).toHaveLength(0);
    expect(s.book?.name).toBe('Stacks & queues – 例.pdf');
    expect(s.activeNodeId).toBe(s.rootNodeId);
    const path = '/api/v1/books/' + s.id;
    const origin = new URL(app.url).origin;
    expect((await request.get(origin + path)).status()).toBe(401);
    expect(
      (
        await page.request.post(origin + '/api/v1/books', {
          headers: {
            Origin: origin,
            'Content-Type': 'application/pdf',
            'X-Book-Settings': encodeURIComponent(
              JSON.stringify({ name: 'invalid.pdf', providerId: 'mock' }),
            ),
          },
          data: Buffer.from('bad'),
        })
      ).status(),
    ).toBe(400);
    expect((await page.request.get(origin + path)).ok()).toBeTruthy();
    await page.getByRole('button', { name: 'Next Page' }).click();
    await expect.poll(async () => (await snapshot(page)).book?.position?.anchor.pageIndex).toBe(1);
    await page.getByRole('button', { name: 'Zoom In' }).click();
    await expect
      .poll(async () => (await snapshot(page)).book?.position?.zoom)
      .toEqual({ level: 1.25 });
    await app.stop();
    app = await serve(home);
    await page.goto(app.url);
    await expect(page.getByRole('button', { name: '2 / 3' })).toBeVisible();
    expect((await snapshot(page)).runs).toHaveLength(0);
    await expect(page.getByRole('textbox', { name: 'Zoom Level' })).toHaveValue('125');
    const next = new URL(app.url).origin + path;
    expect((await (await page.request.get(next)).body()).equals(pdf)).toBeTruthy();
    await page.getByTitle('Session settings').click();
    await expect(page.getByLabel('Workspace path')).toHaveCount(0);
    page.once('dialog', (d) => d.accept());
    await page.getByText('Delete session').click();
    await expect(page.getByLabel('Root question')).toBeVisible();
    expect((await page.request.get(next)).status()).toBe(404);
  } finally {
    await app.stop();
    rmSync(home, { recursive: true, force: true });
  }
});

test('Quote PDF text, follow the branch, then revisit it by highlight and tree', async ({
  page,
}) => {
  const home = temp(),
    app = await serve(home);
  try {
    await page.setViewportSize({ width: 1180, height: 820 });
    await page.goto(app.url);
    await book(page);
    const root = await snapshot(page);
    const origin = new URL(app.url).origin;
    const submit = (nodeId: string, data: object) =>
      page.request.post(origin + '/api/v1/nodes/' + nodeId + '/children', {
        headers: { Origin: origin, 'Idempotency-Key': crypto.randomUUID() },
        data,
      });
    expect((await submit(root.rootNodeId, { question: 'No quote' })).status()).toBe(400);
    // Drag across the first paragraph in the generated, fixed-size sample.
    await expect(async () => {
      await page.mouse.move(271, 363);
      await page.mouse.down();
      await page.mouse.move(700, 363, { steps: 16 });
      await page.mouse.up();
      await expect(page.getByRole('button', { name: 'Ask AI' })).toBeVisible({ timeout: 700 });
    }).toPass({ timeout: 6000 });
    await page.getByRole('button', { name: 'Ask AI' }).click();
    const quote = page.locator('.bookSource blockquote');
    await expect(quote).toHaveText('Every stack remembers its last item.');
    expect((await snapshot(page)).runs).toHaveLength(0);
    await page.getByLabel('Ask about this passage').fill('What is a stack?');
    await page.locator('.bookAsk .primary').click();
    const suggestions = page.locator('.suggestions button');
    await expect(suggestions).toHaveCount(3);
    const s = await snapshot(page);
    const anchor = s.nodes[1].bookQuote!;
    expect(anchor.text).toBe('Every stack remembers its last item.');
    if (!('pages' in anchor)) throw Error('Expected PDF quotation');
    expect(anchor.pages[0].index).toBe(0);
    expect(s.runs[0].contextManifest?.bookQuoteNodeId).toBe(s.activeNodeId);
    expect(
      (await submit(s.activeNodeId, { question: 'Replace quote', bookQuote: anchor })).status(),
    ).toBe(400);
    await page.getByRole('button', { name: 'Question tree', exact: true }).click();
    await page.getByText('Back to question').click();
    await page
      .locator('article strong')
      .first()
      .evaluate((el) => {
        const selection = window.getSelection()!;
        const range = new Range();
        range.selectNodeContents(el);
        selection.removeAllRanges();
        selection.addRange(range);
      });
    await expect(page.getByText('Attach passage')).toBeVisible();
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    await page.getByTitle('Expand exploration').click();
    await expect(page.locator('.bookStage')).not.toBeVisible();
    await suggestions.first().click();
    await expect(page.locator('.article h1')).not.toHaveText('What is a stack?');
    await expect(suggestions).toHaveCount(3);
    await page.reload();
    await expect(quote).toHaveText(anchor.text);
    const child = await snapshot(page);
    expect(child.runs).toHaveLength(2);
    expect(child.runs[1].contextManifest?.bookQuoteNodeId).toBe(s.activeNodeId);
    await page.getByText('Resolve & return').click();
    await expect(page.locator('.article h1')).toHaveText('What is a stack?');
    await page.getByText('Resolve & return').click();
    await expect(page.locator('.bookPanel')).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Question tree · 1' })).toBeVisible();
    await expect(async () => {
      await page.mouse.click(400, 362);
      await expect(page.locator('.article h1')).toHaveText('What is a stack?', { timeout: 600 });
    }).toPass({ timeout: 6000 });
    await page.getByRole('button', { name: 'Next Page' }).click();
    await expect(page.getByRole('button', { name: '2 / 3' })).toBeVisible();
    await page.getByText('Page 1 · Go to quote').click();
    await expect(page.getByRole('button', { name: '1 / 3' })).toBeVisible();
    await page.getByRole('button', { name: 'Question tree', exact: true }).click();
    await expect(page.locator('aside .node')).toHaveCount(3);
    await page.locator('aside .node').last().click();
    await expect(quote).toHaveText(anchor.text);
    await page.setViewportSize({ width: 390, height: 840 });
    await page.getByText('Page 1 · Go to quote').click();
    await expect(page.locator('.bookStage')).toBeVisible();
    await page.getByText('Back to question').click();
    await expect(quote).toBeVisible();
    expect((await snapshot(page)).runs).toHaveLength(2);
  } finally {
    await app.stop();
    rmSync(home, { recursive: true, force: true });
  }
});

test('The PDF picker accepts 500 MB and rejects one byte more', async ({ page }) => {
  const home = temp();
  const app = await serve(home);
  try {
    await page.goto(app.url);
    await page.getByText('Read a book').click();
    await expect(page.getByText(/Up to 500 MB/)).toBeVisible();
    const picker = page.getByLabel('PDF or EPUB book');
    const open = page.getByRole('button', { name: 'Open book' });
    // Sparse files exercise browser File.size without transferring a large book.
    for (const extra of [0, 1]) {
      const file = join(home, 'book-' + extra + '.pdf');
      writeFileSync(file, '');
      truncateSync(file, 500 * 1024 * 1024 + extra);
      await picker.setInputFiles(file);
      if (!extra) await expect(open).toBeEnabled();
      else await expect(open).toBeDisabled();
    }
    await expect(page.getByRole('alert')).toContainText('Choose a PDF or EPUB up to 500 MB.');
  } finally {
    await app.stop();
    rmSync(home, { recursive: true, force: true });
  }
});

test('Book search resumes local preparation, rejects ungrounded answers and preserves mobile navigation', async ({
  page,
  request,
}) => {
  const home = temp(),
    app = await serve(home, { DFS_MOCK_SCRIPT: 'skip-tools,ok' });
  try {
    await page.goto(app.url);
    await book(page);
    const s = await snapshot(page);
    const origin = new URL(app.url).origin;
    const path = origin + '/api/v1/books/' + s.id + '/index';
    const post = (data: object) => page.request.post(path, { headers: { Origin: origin }, data });
    expect((await request.get(path)).status()).toBe(401);
    expect((await post({ start: 0, total: 3, pages: ['First page'] })).ok()).toBeTruthy();
    expect((await post({ start: 0, total: 3, pages: ['Overwrite'] })).status()).toBe(409);
    expect(
      (
        await page.request.post(origin + '/api/v1/nodes/' + s.rootNodeId + '/children', {
          headers: { Origin: origin, 'Idempotency-Key': crypto.randomUUID() },
          data: { question: 'Search?', bookSearch: true },
        })
      ).status(),
    ).toBe(409);
    await page.setViewportSize({ width: 390, height: 840 });
    await page.getByRole('button', { name: 'Ask the book' }).click();
    await expect(page.getByText('3 of 3 pages have searchable text.')).toBeVisible();
    expect((await snapshot(page)).runs).toHaveLength(0);
    await page.getByLabel('Ask the book').fill('Find the end');
    await page.getByRole('button', { name: 'Search book' }).click();
    await expect(page.getByText(/did not consult the book/)).toBeVisible();
    expect((await snapshot(page)).revisions).toHaveLength(0);
    await page.getByRole('button', { name: 'Retry' }).click();
    await page.getByRole('button', { name: 'p. 3' }).click();
    await expect(page.getByRole('button', { name: '3 / 3' })).toBeVisible();
    await page.getByText('Back to question').click();
    await expect(page.locator('.bookEvidence')).toHaveCount(1);
    await page.getByTitle('Session settings').click();
    page.once('dialog', (d) => d.accept());
    await page.getByText('Delete session').click();
    await expect(page.getByLabel('Root question')).toBeVisible();
    expect((await page.request.get(path)).status()).toBe(404);
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(join(home, 'learning.sqlite'), { readOnly: true });
    try {
      for (const table of ['book_index', 'book_text'])
        expect(db.prepare('SELECT * FROM ' + table).all()).toEqual([]);
    } finally {
      db.close();
    }
  } finally {
    await app.stop();
    rmSync(home, { recursive: true, force: true });
  }
});
