import { test, expect, type Page } from '@playwright/test';
import { rmSync } from 'node:fs';
import { serve, temp } from './server.ts';
import { snapshot } from './helpers.ts';

async function book(page: Page) {
  const doc = await page.context().newPage();
  await doc.setContent(
    '<style>@page{size:612pt 792pt;margin:60pt;}body{font:20pt Georgia} p{break-after:page}</style><h2>Reading together</h2><p>Every stack remembers its last item.</p><p>On page two queues work differently.</p><p>Here is the third page.</p>',
  );
  const buffer = await doc.pdf({ preferCSSPageSize: true });
  await doc.close();
  await page.getByText('Read a PDF').click();
  await page
    .getByLabel('PDF book')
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
