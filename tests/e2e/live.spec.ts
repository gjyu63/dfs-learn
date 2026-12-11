import { test, expect, type Page } from '@playwright/test';
import { rmSync, writeFileSync, mkdirSync, realpathSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { diagnose } from '../../packages/agent-providers/codex.ts';
import { serve, temp } from './server.ts';
import { snapshot, create } from './helpers.ts';
import type { Session } from '../../packages/contracts/index.ts';

const limit = Number(process.env.DFS_LEARN_MAX_LIVE_RUNS || 1);
const timeout = Number(process.env.DFS_TIMEOUT_MS || 180000);
test.use({ trace: 'off', screenshot: 'off' });
test('L01 general learning with the installed Codex CLI', async ({ page }) => {
  test.setTimeout(timeout * limit + 60000);
  if (process.env.DFS_LEARN_LIVE !== '1' || limit !== 1)
    throw Error('BLOCKED: set DFS_LEARN_LIVE=1 and DFS_LEARN_MAX_LIVE_RUNS=1 to authorize L01');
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
    const rev = s.revisions.find((a) => a.runId === r.id)!;
    expect(rev.markdown.trim()).toBeTruthy();
    await expect(page.locator('article')).not.toBeEmpty();
    await page.screenshot({ path: resolve(folder, testId + '.png') });
    writeFileSync(resolve(folder, testId + '.md'), rev.markdown.slice(0, 16000));
    return s;
  }
  try {
    await page.goto(app.url);
    if (model) {
      await page.getByText('Preferences').click();
      await page.getByLabel('Model', { exact: true }).fill(model);
    }
    await create(page, 'In two sentences, how does a stack differ from a queue?');
    const general = await completed('L01');
    await page.reload();
    await expect(page.locator('article')).not.toBeEmpty();
    expect((await snapshot(page)).revisions).toEqual(general.revisions);
    expect(general.runs).toHaveLength(1);
    expect(runs).toHaveLength(limit);
    result = 'PASS';
  } finally {
    const report = {
      result,
      commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
      stagedTree: execFileSync('git', ['write-tree'], { encoding: 'utf8' }).trim(),
      version: info.version,
      model,
      elapsedMs: Date.now() - started,
      invocations: runs.filter((r) => r.process).length,
      tests: ['L01'],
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
    rmSync(home, { recursive: true, force: true });
  }
});
