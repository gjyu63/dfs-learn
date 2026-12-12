import { test, expect } from '@playwright/test';
import { rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fixture } from '../fixtures/repo.ts';
import { serve, temp } from './server.ts';
import { snapshot, create } from './helpers.ts';

test.use({ trace: 'off', screenshot: 'off' });
for (const [id, label, optIn] of [
  ['claude', 'Claude', 'DFS_LEARN_CLAUDE_LIVE'],
  ['agency', 'Agency CP', 'DFS_LEARN_AGENCY_LIVE'],
])
  test(`${label} answers a project question and stays selected for a follow-up`, async ({
    page,
  }) => {
    test.setTimeout(420000);
    if (process.env[optIn] !== '1')
      throw Error(`This test requires ${optIn}=1 and two authorized ${label} launches.`);
    const home = temp(),
      repo = fixture();
    const app = await serve(home, {
      DFS_PROVIDER: 'codex',
      DFS_CODEX_BIN: join(home, 'disabled'),
      ...(id === 'agency' ? { DFS_AGENCY_BIN: '' } : { DFS_CLAUDE_BIN: '' }),
      DFS_LEARN_MAX_LIVE_RUNS: '2',
    });
    async function completed(count: number) {
      await expect(page.getByRole('status')).not.toHaveText(
        /^(Queued|Starting provider|Preparing explanation)$/,
        { timeout: 190000 },
      );
      const s = await snapshot(page);
      expect(s.runs).toHaveLength(count);
      const r = s.runs.at(-1)!;
      console.log(label, count, r.state, r.process?.version, r.usage);
      expect(r.state, r.message).toBe('completed');
      expect(r.providerId).toBe(id);
      expect(basename(r.process!.executable).replace(/\.exe$/i, '')).toBe(id);
      await expect(page.locator('.suggestions button')).toHaveCount(3);
      return s;
    }
    try {
      page.on('dialog', (d) => d.accept());
      await page.goto(app.url);
      await page.getByRole('radio', { name: label }).check();
      await expect(page.getByRole('alert')).toHaveCount(0);
      await page.getByLabel('Workspace path').fill(repo.root);
      await create(
        page,
        'Read src/policy.ts in the approved project. What is the exact POLICY_MARKER value, and what does applyPolicy(-3) return? Cite the declaration and function with line numbers.',
      );
      const first = await completed(1);
      const answer = first.revisions[0];
      expect(answer.markdown.replaceAll('\\_', '_')).toContain(repo.marker);
      expect(answer.markdown).toMatch(/zero|\b0\b/i);
      expect(
        answer.sources.some((x) => x.status === 'verified' && x.relativePath === 'src/policy.ts'),
      ).toBeTruthy();
      await page.getByTitle('Session settings').click();
      await expect(page.getByRole('radio')).toHaveCount(0);
      await page.getByTitle('Clear folder').click();
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.locator('.directory')).toHaveCount(0);
      await page.reload();
      await page
        .getByLabel('Follow-up question')
        .fill('Using only your previous explanation, why does this negative input become zero?');
      await page.getByText('Add child', { exact: true }).click();
      await expect(page.locator('.article h1')).toContainText('negative input');
      const child = await completed(2);
      expect(child.runs[1].workspaceId).toBeNull();
      expect(child.runs[1].contextManifest?.ancestors[0].revisionId).toBe(answer.id);
      expect(child.revisions[1].markdown).toMatch(/zero|\b0\b/i);
      expect(child.revisions[1].sources).toEqual([]);
    } finally {
      await app.stop();
      rmSync(home, { recursive: true, force: true });
      try {
        expect(repo.state()).toEqual(repo.initial);
      } finally {
        repo.cleanup();
      }
    }
  });
