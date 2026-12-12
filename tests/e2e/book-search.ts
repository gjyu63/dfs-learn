import { expect, type Page } from '@playwright/test';
import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { homedir } from 'node:os';
import { executable } from '../../packages/agent-providers/codex.ts';
import { findCli } from '../../packages/agent-providers/cli-process.ts';
import { serve, temp } from './server.ts';
import { snapshot } from './helpers.ts';

export async function searchBook(page: Page, id: 'codex' | 'claude' | 'agency', live = false) {
  const home = temp();
  const fixture = resolve('tests/fixtures/' + id + '.mjs');
  const app = await serve(home, {
    DFS_PROVIDER: 'codex',
    DFS_LEARN_MAX_LIVE_RUNS: '2',
    DFS_CODEX_BIN: id === 'codex' ? (live ? '' : fixture) : resolve(home, 'disabled'),
    ...(id === 'claude' ? { DFS_CLAUDE_BIN: live ? '' : fixture } : {}),
    ...(id === 'agency' ? { DFS_AGENCY_BIN: fixture, AGENCY_COPILOT_PATH: fixture } : {}),
  });
  try {
    const doc = await page.context().newPage();
    const key = 'KEY' + Math.floor(1e8 + Math.random() * 1e8),
      marker = 'CODE' + Math.floor(1e8 + Math.random() * 1e8);
    await doc.setContent(
      '<style>@page{size:612pt 792pt;margin:60pt;}body{font:18pt Georgia} p{break-after:page}</style><p>Silver Shuttle uses route ' +
        key +
        '. Look up this route in the appendix.</p><p>The depot opens at noon on Fridays.</p><p>Appendix for ' +
        key +
        '. The verified delivery code is ' +
        marker +
        '.</p>',
    );
    const buffer = await doc.pdf({ preferCSSPageSize: true });
    await doc.close();
    await page.goto(app.url);
    await page.getByText('Read a PDF').click();
    await page
      .getByRole('radio', { name: { codex: 'Codex', claude: 'Claude', agency: 'Agency CP' }[id] })
      .check();
    await page
      .getByLabel('PDF book')
      .setInputFiles({ name: 'Transit.pdf', mimeType: 'application/pdf', buffer });
    await page.getByText('Open book', { exact: true }).click();
    await page.getByRole('button', { name: 'Ask the book' }).click();
    await page
      .getByLabel('Ask the book')
      .fill(
        'Search for Silver Shuttle first. Then search for its route key, read the appendix page and report the exact delivery code. Cite both pages.',
      );
    await expect(page.getByText('3 of 3 pages have searchable text.')).toBeVisible();
    expect((await snapshot(page)).runs).toHaveLength(0);
    await page.getByRole('button', { name: 'Search book' }).click();
    async function completed(count: number) {
      await expect
        .poll(
          async () => {
            const s = await snapshot(page);
            return s.runs.length === count && !['running', 'queued'].includes(s.runs.at(-1)!.state);
          },
          { timeout: live ? 190000 : 12000 },
        )
        .toBe(true);
      const s = await snapshot(page);
      const run = s.runs.at(-1)!;
      console.log(
        id,
        count,
        run.id,
        run.startedAt,
        run.finishedAt,
        run.state,
        run.message,
        run.process?.version,
        run.usage,
        run.bookActivity,
      );
      expect(run.state, run.message).toBe('completed');
      expect(run.providerId).toBe(id);
      if (live)
        expect(run.process?.executable).toBe(
          id === 'codex'
            ? executable()
            : findCli('claude', undefined, [resolve(homedir(), '.local/bin')]),
        );
      expect(run.bookActivity?.pages).toContain(3);
      await expect(page.locator('article')).toContainText(marker);
      await expect(page.locator('.suggestions button')).toHaveCount(3);
      await expect(page.locator('.bookEvidence')).toHaveCount(1);
      return s;
    }
    const first = await completed(1);
    const activity = first.runs[0].bookActivity!;
    expect(activity.pages).toContain(1);
    expect(activity.searches.join(' ').toLowerCase()).toContain(key.toLowerCase());
    expect(activity.reads).toContain(3);
    if (!live) {
      await expect(page.locator('.bookCitation')).toHaveCount(2);
      await expect(page.locator('article a')).toHaveCount(0);
    }
    await page.getByRole('button', { name: 'p. 3', exact: true }).first().click();
    await expect(page.getByRole('button', { name: '3 / 3' })).toBeVisible();
    await page.reload();
    await page
      .getByLabel('Follow-up question')
      .fill(
        'Read page 3 again. Does the appendix confirm that exact delivery code? Repeat it and cite the page.',
      );
    await page.getByText('Add child', { exact: true }).click();
    const second = await completed(2);
    expect(second.runs[1].contextManifest?.bookSearchNodeId).toBe(first.activeNodeId);
    expect(second.runs[1].contextManifest?.ancestors.at(-1)?.revisionId).toBe(
      first.revisions[0].id,
    );
    await page.getByText('Resolve & return').click();
    await expect(page.locator('.article h1')).toContainText('Silver Shuttle');
    await page.getByTitle('Return to book').click();
    await page.getByRole('button', { name: 'Question tree · 1' }).click();
    await page.getByText(/Book search · Search for Silver/).click();
    await expect(page.locator('article')).toContainText(marker);
    expect((await snapshot(page)).runs).toHaveLength(2);
  } finally {
    await app.stop();
    rmSync(home, { recursive: true, force: true });
  }
}
