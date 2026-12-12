import { test, expect, type Page } from '@playwright/test';
import { rmSync } from 'node:fs';
import { serve, temp } from './server.ts';
import { snapshot } from './helpers.ts';
import { epub } from '../fixtures/epub.ts';

async function pick(page: Page, buffer: Buffer) {
  await page
    .getByLabel('PDF or EPUB book')
    .setInputFiles({ name: 'Transit.epub', mimeType: 'application/epub+zip', buffer });
  await page.getByText('Open book', { exact: true }).click();
}
test('EPUB preserves appearance, location, highlights and DFS questions across restarts', async ({
  page,
}) => {
  const home = temp();
  let app = await serve(home);
  try {
    await page.goto(app.url);
    await page.getByText('Read a book').click();
    const file = await epub([
      '<h1>First</h1><p><a href="1.xhtml#timing">See timetable</a></p>',
      '<h1 id="timing">Timetable</h1><p>Take the <b>Silver Shuttle</b> from the pier.</p>' +
        Array.from(
          { length: 80 },
          (_, i) =>
            '<p>Departure ' +
            i +
            ' to the northern provinces with connections to the early ferry.</p>',
        ).join(''),
      '<h1>Last</h1>',
    ]);
    await pick(page, file);
    await page.getByText('See timetable').click();
    const text = page.locator('.epubText p').first();
    await expect(text).toContainText('Silver Shuttle');
    const toc = page.getByLabel('Table of contents');
    await expect(toc).toHaveValue('1');
    await page.getByLabel('Reading appearance').click();
    await page.getByLabel('Theme').selectOption('sepia');
    await page.getByLabel('Text size').fill('23');
    await page.getByLabel('Line spacing').selectOption('2');
    await page.locator('.epubScroll').evaluate((el) => (el.scrollTop = 1600));
    await expect
      .poll(async () => (await snapshot(page)).book?.epubPosition?.offset)
      .toBeGreaterThan(200);
    const state = await snapshot(page);
    expect(state.book?.epubPosition).toMatchObject({
      section: 1,
      size: 23,
      theme: 'sepia',
      spacing: 2,
    });
    expect(state.runs).toHaveLength(0);
    const res = await page.request.get(new URL(app.url).origin + '/api/v1/books/' + state.id);
    expect(res.headers()['content-type']).toContain('application/epub+zip');
    expect((await res.body()).equals(file)).toBeTruthy();
    await app.stop();
    app = await serve(home);
    await page.goto(app.url);
    await expect(toc).toHaveValue('1');
    await expect(page.locator('.epub')).toHaveAttribute('data-theme', 'sepia');
    await expect
      .poll(() => page.locator('.epubScroll').evaluate((el) => el.scrollTop))
      .toBeGreaterThan(1000);
    await text.scrollIntoViewIfNeeded();
    await text.selectText();
    await page.getByRole('button', { name: 'Ask AI' }).click();
    await page.getByLabel('Ask about this passage').fill('Where do we board?');
    await page.getByRole('button', { name: 'Ask AI' }).click();
    await expect(page.locator('.suggestions button')).toHaveCount(3);
    const quote = (await snapshot(page)).nodes[1].bookQuote!;
    expect(quote).toMatchObject({
      section: 1,
      title: 'Timetable',
      text: 'Take the Silver Shuttle from the pier.',
    });
    const highlight = () =>
      page.evaluate(() => [...(CSS.highlights.get('epub-quote') || [])].map((r) => r.toString()));
    await expect.poll(highlight).toEqual([quote.text]);
    await page.locator('.suggestions button').first().click();
    await expect(page.locator('.suggestions button')).toHaveCount(3);
    await page.reload();
    await expect(page.locator('.bookSource blockquote')).toHaveText(quote.text);
    await expect.poll(highlight).toEqual([quote.text]);
    await toc.selectOption('2');
    await expect(page.locator('.epubText')).toContainText('Last');
    await page.getByText('Timetable · Go to quote').click();
    await expect(text).toBeInViewport();
    await page.getByTitle('Return to book').click();
    await expect.poll(highlight).toEqual([quote.text]);
    await text.locator('b').click();
    await expect(page.locator('.article h1')).toHaveText('Where do we board?');
    expect((await snapshot(page)).runs).toHaveLength(2);
  } finally {
    await app.stop();
    rmSync(home, { recursive: true, force: true });
  }
});
test('EPUB rejects malformed and encrypted archives and displays passive book content', async ({
  page,
}) => {
  const home = temp(),
    app = await serve(home);
  try {
    const requests: string[] = [];
    page.on('request', (r) => {
      if (r.url().startsWith('https:')) requests.push(r.url());
    });
    await page.goto(app.url);
    await page.getByText('Read a book').click();
    await pick(page, Buffer.from('not a zip'));
    await expect(page.getByRole('alert')).toContainText('DRM-free');
    await pick(
      page,
      await epub(['<p>secret</p>'], {
        'META-INF/encryption.xml': '<EncryptionMethod Algorithm="unsupported"/>',
      }),
    );
    await expect(page.getByRole('alert')).toContainText('encrypted');
    await pick(
      page,
      await epub([
        '<p onclick="alert(1)">Safe&nbsp;text</p><script>document.body.textContent="unsafe"</script><iframe src="https://example.org/frame"/><a href="https://example.org">External</a><img src="https://example.org/image.png"/><style>body{display:none}</style>',
      ]),
    );
    await expect(page.locator('.epubText')).toContainText('Safe text');
    await expect(page.locator('.epubText :is(a,style,iframe,script,[onclick],[src])')).toHaveCount(
      0,
    );
    await page.getByText('External').click();
    await page.getByText('Ask the book').click();
    await expect(
      page.getByText('Search ready · 1 searchable passage', { exact: true }),
    ).toBeVisible();
    expect(requests).toEqual([]);
    expect((await snapshot(page)).runs).toHaveLength(0);
  } finally {
    await app.stop();
    rmSync(home, { recursive: true, force: true });
  }
});

test('Long EPUB chapter citations reach the indexed passage on mobile', async ({ page }) => {
  const home = temp(),
    app = await serve(home);
  try {
    await page.setViewportSize({ width: 390, height: 840 });
    await page.goto(app.url);
    await page.getByText('Read a book').click();
    await pick(
      page,
      await epub(['<p>' + 'a'.repeat(2880) + '</p><p>' + 'b'.repeat(1000) + '</p>']),
    );
    await page.getByRole('button', { name: 'Ask the book' }).click();
    await page.getByLabel('Ask the book').fill('Find the end');
    await page.getByRole('button', { name: 'Search book' }).click();
    await page.getByRole('button', { name: 'Departures', exact: true }).click();
    await expect(page.locator('.epubText p').last()).toBeInViewport();
    expect((await snapshot(page)).runs[0].bookActivity?.locations?.[2].offset).toBe(2881);
    await page.getByText('Back to question').click();
    await expect(page.locator('.bookEvidence')).toHaveCount(1);
  } finally {
    await app.stop();
    rmSync(home, { recursive: true, force: true });
  }
});
