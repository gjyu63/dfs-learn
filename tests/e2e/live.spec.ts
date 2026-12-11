import { fixture } from '../fixtures/repo.ts';
import { test, expect, type Page } from '@playwright/test';
import { rmSync, writeFileSync, mkdirSync, realpathSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { diagnose } from '../../packages/agent-providers/codex.ts';
import { serve, temp } from './server.ts';
import { snapshot, create } from './helpers.ts';
import type { Session } from '../../packages/contracts/index.ts';

const limit = Number(process.env.DFS_LEARN_MAX_LIVE_RUNS || 4);
const timeout = Number(process.env.DFS_TIMEOUT_MS || 180000);
test.use({ trace: 'off', screenshot: 'off' });
test('Live browser acceptance with the installed Codex CLI', async ({ page }) => {
  test.setTimeout(timeout * limit + 60000);
  if (process.env.DFS_LEARN_LIVE !== '1' || ![1, 4].includes(limit))
    throw Error(
      'BLOCKED: set DFS_LEARN_LIVE=1 and DFS_LEARN_MAX_LIVE_RUNS=1 for L01 or 4 for full acceptance',
    );
  const info = (() => {
    try {
      return diagnose();
    } catch (e) {
      throw Error('BLOCKED: ' + (e as Error).message);
    }
  })();
  expect(['codex', 'codex.js']).toContain(basename(info.file));
  expect(info.file).not.toBe(realpathSync('tests/fixtures/codex.mjs'));
  const model = process.env.DFS_LEARN_TEST_MODEL || null;
  const reasoningEffort = process.env.DFS_LEARN_TEST_EFFORT || null;
  async function selectModel() {
    if (model) await page.getByLabel('Model', { exact: true }).selectOption(model);
    if (reasoningEffort)
      await page.getByLabel('Reasoning effort', { exact: true }).selectOption(reasoningEffort);
  }
  const repo = limit === 4 ? fixture() : null;
  const home = temp(),
    started = Date.now();
  const folder = resolve('artifacts', 'live-' + started);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const env = { DFS_PROVIDER: 'codex', DFS_LEARN_MAX_LIVE_RUNS: String(limit) };
  let app = await serve(home, env);
  const runs: Session['runs'] = [];
  let result = 'FAIL';
  async function completed(testId: string) {
    await expect(page.getByRole('status')).not.toHaveText(
      /^(Queued|Starting provider|Preparing explanation|Running a read-only command)$/,
      { timeout: timeout + 8000 },
    );
    const s = await snapshot(page);
    const r = s.runs.at(-1)!;
    runs.push(r);
    if (['quota', 'auth', 'network', 'unavailable'].includes(r.errorCode || '')) {
      result = 'BLOCKED';
      throw Error('BLOCKED: ' + r.message);
    }
    expect(r.state, r.message).toBe('completed');
    expect(r.process?.executable).toBe(info.file);
    expect(r.process?.version).toBe(info.version);
    expect(r.process?.finishedAt).toBeTruthy();
    expect(r.providerId).toBe('codex');
    expect(r.modelId).toBe(model);
    expect(r.reasoningEffort).toBe(reasoningEffort);
    const rev = s.revisions.find((a) => a.runId === r.id)!;
    expect(rev.markdown.trim()).toBeTruthy();
    expect(rev.suggestions).toHaveLength(3);
    expect(new Set(rev.suggestions).size).toBe(3);
    await expect(
      page.getByRole('group', { name: 'Suggested questions' }).getByRole('button'),
    ).toHaveText(rev.suggestions!);
    writeFileSync(resolve(folder, testId + '-suggestions.json'), JSON.stringify(rev.suggestions));
    await expect(page.locator('article')).not.toBeEmpty();
    await page
      .locator('.directory')
      .evaluateAll((elements) =>
        elements.forEach((el) => el.setAttribute('style', 'visibility:hidden')),
      );
    await page.screenshot({ path: resolve(folder, testId + '.png') });
    writeFileSync(resolve(folder, testId + '.md'), rev.markdown.slice(0, 16000));
    return s;
  }
  try {
    await page.goto(app.url);
    await selectModel();
    await create(page, 'In two sentences, how does a stack differ from a queue?');
    const general = await completed('L01');
    await page.reload();
    await expect(page.locator('article')).not.toBeEmpty();
    expect((await snapshot(page)).revisions).toEqual(general.revisions);
    expect(general.runs).toHaveLength(1);
    if (repo) {
      await page.getByText('New session', { exact: true }).click();
      await page.getByLabel('Workspace path').fill(repo.root);
      await selectModel();
      page.once('dialog', async (d) => {
        if (d.message().includes(repo.root)) await d.accept();
        else await d.dismiss();
      });
      const question =
        'Trace how the service applies its policy. Identify the exact policy marker and multiplier, and cite the files and lines.';
      await create(page, question);
      const root = await completed('L02');
      const first = root.revisions[0];
      expect(root.runs).toHaveLength(1);
      expect(first.markdown.replaceAll('\\_', '_')).toContain(repo.marker);
      expect(first.markdown).toMatch(/\b(7|seven)\b/i);
      const verified = first.sources.filter((x) => x.status === 'verified');
      expect(verified.some((x) => x.relativePath === 'src/service.ts')).toBeTruthy();
      expect(
        verified.some((x) => x.relativePath === 'src/policy.ts' && x.startLine === 1),
      ).toBeTruthy();
      await page
        .locator('.sources button')
        .filter({ hasText: /src\/policy.ts:1–/ })
        .first()
        .click();
      await expect(page.locator('.sources pre')).toContainText(repo.marker);
      await page.locator('.sources pre').scrollIntoViewIfNeeded();
      await page.screenshot({ path: resolve(folder, 'source.png') });
      await page.locator('article').evaluate((el) => {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const text = walker.currentNode.textContent!;
          const match = text.match(/policy|service/i);
          if (!match) continue;
          const range = new Range();
          range.setStart(walker.currentNode, match.index!);
          range.setEnd(walker.currentNode, match.index! + match[0].length);
          getSelection()!.removeAllRanges();
          getSelection()!.addRange(range);
          return;
        }
        throw Error('No relevant passage in root answer');
      });
      await page.getByText('Attach passage', { exact: true }).click();
      const follow =
        'Why is the policy behavior you just described important, and what happens to a negative input? Relate it to the original service flow.';
      await page.getByLabel('Follow-up question').fill(follow);
      await page.getByText('Add child', { exact: true }).click();
      await expect(page.locator('.article > h1')).toHaveText(follow);
      const child = await completed('L03');
      expect(child.runs).toHaveLength(2);
      expect(child.runs[1].contextManifest?.ancestors[0].revisionId).toBe(first.id);
      expect(child.runs[1].contextManifest?.anchor?.answerRevisionId).toBe(first.id);
      expect(child.revisions[1].markdown).toMatch(/zero|\b0\b/i);
      expect(child.revisions[1].markdown).toMatch(/service|applyPolicy/i);
      await page.getByText('Resolve & return', { exact: true }).click();
      await expect(page.locator('.article > h1')).toHaveText(question);
      expect((await snapshot(page)).runs).toHaveLength(2);
      await page.getByText('Synthesize', { exact: true }).click();
      await expect.poll(async () => (await snapshot(page)).runs.length).toBe(3);
      await expect(page.getByText('Cancel', { exact: true }))
        .toBeVisible({ timeout: 5000 })
        .catch(() => {});
      const final = await completed('L04');
      expect(final.runs).toHaveLength(3);
      expect(final.runs[2].contextManifest?.children).toContainEqual({
        id: child.activeNodeId,
        understanding: 'resolved',
        revisionId: child.revisions[1].id,
      });
      expect(final.revisions[0]).toEqual(first);
      expect(final.revisions[2].nodeId).toBe(root.rootNodeId);
      expect(final.revisions[2].markdown).toMatch(/service|applyPolicy/i);
      expect(final.revisions[2].markdown).toMatch(/clamp|negative|zero|\b0\b/i);
      await page.getByRole('button', { name: 'Resolve', exact: true }).click();
      await expect(page.locator('.badge')).toHaveText('resolved');
      await app.stop();
      app = await serve(home, { ...env, DFS_LEARN_MAX_LIVE_RUNS: '0' });
      await page.goto(app.url);
      await expect(page.locator('.badge')).toHaveText('resolved');
      const restored = await snapshot(page);
      expect(restored.runs).toHaveLength(3);
      expect(restored.revisions).toEqual(final.revisions);
      expect(restored.nodes[1].parentAnchor?.answerRevisionId).toBe(first.id);
      expect(restored.nodes[1].understanding).toBe('resolved');
      expect(repo.state()).toEqual(repo.initial);
      writeFileSync(
        resolve(folder, 'fixture.json'),
        JSON.stringify({ before: repo.initial, after: repo.state() }, null, 2),
      );
    }
    expect(runs).toHaveLength(limit);
    expect(new Set(runs.map((r) => r.id)).size).toBe(limit);
    result = 'PASS';
  } finally {
    const report = {
      result,
      commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
      stagedTree: execFileSync('git', ['write-tree'], { encoding: 'utf8' }).trim(),
      version: info.version,
      model,
      reasoningEffort,
      elapsedMs: Date.now() - started,
      invocations: runs.filter((r) => r.process).length,
      tests: repo ? ['L01', 'L02', 'L03', 'L04'] : ['L01'],
      runs: runs.map(
        ({ id, providerId, providerThreadId, state, startedAt, finishedAt, usage, errorCode }) => ({
          id,
          providerId,
          providerThreadId,
          state,
          startedAt,
          finishedAt,
          usage,
          errorCode,
        }),
      ),
    };
    writeFileSync(resolve(folder, 'report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
    await app.stop();
    repo?.cleanup();
    rmSync(home, { recursive: true, force: true });
  }
});
