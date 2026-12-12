import { test, expect } from '@playwright/test';
import { rmSync, symlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { serve, temp } from './server.ts';
import { snapshot, create } from './helpers.ts';
test('Agency CP is selectable and stays selected for follow-ups', async ({ page }) => {
  const home = temp();
  const app = await serve(home, {
    DFS_PROVIDER: 'codex',
    DFS_CODEX_BIN: resolve(home, 'no-codex'),
    DFS_AGENCY_BIN: process.env.DFS_TEST_AGENCY_FIXTURE || resolve('tests/fixtures/agency.mjs'),
    AGENCY_COPILOT_PATH:
      process.env.DFS_TEST_AGENCY_FIXTURE || resolve('tests/fixtures/agency.mjs'),
  });
  try {
    await page.goto(app.url);
    await page.getByRole('radio', { name: 'Agency CP' }).check();
    await page.getByLabel('Model', { exact: true }).fill('lesson-model');
    await create(page, 'Agency lesson');
    await expect(page.locator('article')).toHaveText('Agency fixture lesson-model');
    await page.reload();
    await page.locator('.suggestions button').first().click();
    await expect(page.locator('.article h1')).toHaveText('Why this step?');
    await expect(page.locator('article')).toHaveText('Agency fixture lesson-model');
    expect((await snapshot(page)).runs.map((run) => run.providerId)).toEqual(['agency', 'agency']);
  } finally {
    await app.stop();
    rmSync(home, { recursive: true, force: true });
  }
});

test('browser → server → controlled executable', async ({ page }) => {
  const home = temp(),
    app = await serve(home, {
      DFS_PROVIDER: 'codex',
      DFS_CODEX_BIN: resolve('tests/fixtures/codex.mjs'),
    });
  try {
    await page.goto(app.url);
    await create(page, 'ok');
    await expect(page.locator('article')).toHaveText('Fixture answer');
    const s = await snapshot(page);
    expect(s.runs[0].providerThreadId).toEqual('fake');
    expect(s.runs[0].usage?.outputTokens).toBe(5);
  } finally {
    await app.stop();
    rmSync(home, { recursive: true });
  }
});
import { execFileSync } from 'node:child_process';
test('doctor and preconfigured Codex launch use no generation before confirmation', async ({
  page,
}) => {
  const home = temp();
  const cli = (...args: string[]) =>
    execFileSync(process.execPath, [resolve('packages/cli/dfs-learn.mjs'), ...args], {
      env: {
        ...process.env,
        PORT: '0',
        DFS_CODEX_BIN: resolve('tests/fixtures/codex.mjs'),
        DFS_LEARN_HOME: home,
        DFS_PROVIDER: 'codex',
        DFS_CLAUDE_BIN: resolve(home, 'no-claude'),
      },
      encoding: 'utf8',
      timeout: 10000,
    }).trim();
  try {
    expect(cli('doctor')).toContain('No model call made');
    const url = cli('open', '--provider', 'codex', '--no-browser', '--question', 'ready');
    await page.goto(url);
    await expect(page.getByLabel('Root question')).toHaveValue('ready');
    expect(
      await page.evaluate(async () => fetch('/api/v1/sessions').then((r) => r.json())),
    ).toEqual([]);
    await page.getByText('Start learning').click();
    await expect(page.locator('article')).toHaveText('Fixture answer');
    expect((await snapshot(page)).runs).toHaveLength(1);
  } finally {
    cli('stop');
    rmSync(home, { recursive: true, force: true });
  }
});

import { Store } from '../../apps/server/store.ts';
import { database } from '../../packages/learning-core/db.ts';
import { createSession, enqueue, finish } from '../../packages/learning-core/tree.ts';

test('Older answers can request three questions without rewriting the answer', async ({ page }) => {
  const home = temp();
  const s = createSession({ question: 'Original question', providerId: 'codex' });
  const run = enqueue(s, s.rootNodeId);
  run.state = 'running';
  finish(s, run, { markdown: 'Original explanation', sources: [] });
  const db = database(home);
  new Store(db).save(s);
  db.close();
  const app = await serve(home, {
    DFS_PROVIDER: 'codex',
    DFS_CODEX_BIN: resolve('tests/fixtures/codex.mjs'),
  });
  try {
    await page.goto(app.url);
    await expect(page.locator('article')).toHaveText('Original explanation');
    expect((await snapshot(page)).runs).toHaveLength(1);
    const group = page.getByRole('group', { name: 'Suggested questions' });
    await group.getByText('Suggest three follow-ups').click();
    await expect(group.getByRole('button')).toHaveCount(3);
    const updated = await snapshot(page);
    expect(updated.revisions).toEqual(s.revisions);
    expect(updated.runs).toHaveLength(2);
    expect(updated.runs[1].suggestionTarget).toBe(s.revisions[0].id);
    expect(updated.runs[1].workspaceId).toBeNull();
    await page.reload();
    await group.getByText('What is the first step?').click();
    await expect(page.locator('article')).toHaveText('Fixture answer');
    await expect(group.getByRole('button')).toHaveCount(3);
    const child = await snapshot(page);
    expect(child.runs).toHaveLength(3);
    expect(child.revisions[1].suggestions).toEqual(updated.runs[1].suggestions);
    expect(child.runs[2].contextManifest?.ancestors[0].revisionId).toBe(s.revisions[0].id);
  } finally {
    await app.stop();
    rmSync(home, { recursive: true });
  }
});

test('Choose a provider once, preserve it across sessions, and reject overrides', async ({
  page,
}) => {
  const home = temp(),
    project = temp();
  const config = {
    DFS_PROVIDER: 'codex',
    DFS_CODEX_BIN: resolve('tests/fixtures/codex.mjs'),
    DFS_CLAUDE_BIN: resolve('tests/fixtures/claude.mjs'),
  };
  let app = await serve(home, config);
  const picker = page.getByRole('radiogroup', { name: 'Model provider' });
  const claude = picker.getByRole('radio', { name: 'Claude' });
  const codex = picker.getByRole('radio', { name: 'Codex' });
  try {
    await page.goto(app.url);
    await expect(codex).toBeChecked();
    const model = page.getByLabel('Model', { exact: true });
    await model.selectOption('codex-model');
    await claude.check();
    await expect(model).toHaveValue('');
    await model.selectOption('sonnet');
    await page.getByLabel('Workspace path').fill(project);
    page.once('dialog', (d) => d.accept());
    await create(page, 'Claude lesson');
    await expect(page.locator('article')).toHaveText('Claude fixture sonnet');
    const s = await snapshot(page);
    expect(s.providerId).toBe('claude');
    expect(s.workspaceId).toBeTruthy();
    expect(s.runs[0].usage?.outputTokens).toBe(9);
    await page.getByTitle('Session settings').click();
    await expect(picker).toHaveCount(0);
    await expect(page.locator('.lockedProvider')).toContainText('Claude');
    await page.getByTitle('Session settings').click();
    const url = new URL(app.url);
    const override = (route: string, method: string, data: object) =>
      page.request.fetch(url.origin + '/api/v1/' + route, {
        method,
        headers: { Origin: url.origin, 'Idempotency-Key': crypto.randomUUID() },
        data: { ...data, providerId: 'codex' },
      });
    expect((await override('sessions/' + s.id, 'PATCH', { title: 'wrong' })).status()).toBe(400);
    expect(
      (await override('nodes/' + s.rootNodeId + '/runs', 'POST', { kind: 'regenerate' })).status(),
    ).toBe(400);
    expect(
      (
        await override('nodes/' + s.rootNodeId + '/children', 'POST', { question: 'override' })
      ).status(),
    ).toBe(400);
    await page.locator('.suggestions button').first().click();
    await expect(page.locator('.article h1')).toHaveText('Why is this useful?');
    await expect(page.locator('article')).toHaveText('Claude fixture sonnet');
    await page.getByText('New session', { exact: true }).click();
    await expect(codex).toBeChecked();
    await create(page, 'Codex lesson');
    await expect(page.locator('article')).toHaveText('Fixture answer');
    expect((await snapshot(page)).providerId).toBe('codex');
    await app.stop();
    app = await serve(home, config);
    await page.goto(app.url);
    await page.getByLabel('Open session').selectOption(s.id);
    await expect(page.locator('.provider')).toContainText('Claude');
    await page.getByText('Synthesize', { exact: true }).click();
    await expect(page.getByLabel('Answer revision').locator('option')).toHaveCount(2);
    expect((await snapshot(page)).runs.map((r) => r.providerId)).toEqual([
      'claude',
      'claude',
      'claude',
    ]);
  } finally {
    await app.stop();
    rmSync(project, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  }
});

test('Unavailable Claude never falls back to Codex and can be checked again', async ({ page }) => {
  const home = temp();
  const path = resolve(home, 'claude');
  const app = await serve(home, {
    DFS_PROVIDER: 'codex',
    DFS_CODEX_BIN: resolve('tests/fixtures/codex.mjs'),
    DFS_CLAUDE_BIN: path,
  });
  try {
    await page.goto(app.url);
    await page.getByRole('radio', { name: 'Claude' }).check();
    await page.getByLabel('Root question').fill('Keep this question');
    const start = page.getByRole('button', { name: 'Start learning' });
    await expect(start).toBeDisabled();
    const origin = new URL(app.url).origin;
    const res = await page.request.post(origin + '/api/v1/sessions', {
      headers: { Origin: origin, 'Idempotency-Key': crypto.randomUUID() },
      data: { providerId: 'claude', question: 'Do not fall back' },
    });
    expect(res.status()).toBe(409);
    expect(await (await page.request.get(origin + '/api/v1/sessions')).json()).toEqual([]);
    symlinkSync(resolve('tests/fixtures/claude.mjs'), path);
    await page.getByRole('button', { name: 'Check again' }).click();
    await expect(start).toBeEnabled();
    await start.click();
    await expect(page.locator('article')).toHaveText('Claude fixture default');
    expect((await snapshot(page)).providerId).toBe('claude');
  } finally {
    await app.stop();
    rmSync(home, { recursive: true, force: true });
  }
});

test('Model and effort follow the provider, persist, and apply to future runs', async ({
  page,
}) => {
  const home = temp();
  const app = await serve(home, {
    DFS_PROVIDER: 'codex',
    DFS_CODEX_BIN: resolve('tests/fixtures/codex.mjs'),
    DFS_CLAUDE_BIN: resolve('tests/fixtures/claude.mjs'),
  });
  const model = page.getByLabel('Model', { exact: true });
  const effort = page.getByLabel('Reasoning effort', { exact: true });
  try {
    await page.goto(app.url);
    await model.selectOption('codex-model');
    await effort.selectOption('ultra');
    await page.getByText('New session', { exact: true }).click();
    await expect(model).toHaveValue('');
    await expect(effort).toHaveValue('');
    await model.selectOption('codex-model');
    await effort.selectOption('xhigh');
    await page.getByRole('radio', { name: 'Claude' }).check();
    await expect(model).toHaveValue('');
    await expect(effort).toHaveValue('');
    await expect(model.locator('[value="codex-model"]')).toHaveCount(0);
    await model.selectOption('opus');
    await effort.selectOption('max');
    await model.selectOption('haiku');
    await expect(effort).toBeDisabled();
    await expect(effort).toHaveValue('');
    await model.selectOption('opus');
    await effort.selectOption('max');
    await create(page, 'Claude model');
    await expect(page.locator('article')).toHaveText('Claude fixture opus max');
    await page.reload();
    await page.getByTitle('Session settings').click();
    await expect(model).toHaveValue('opus');
    await expect(effort).toHaveValue('max');
    await model.selectOption('sonnet');
    await expect(effort).toHaveValue('');
    await expect(effort.locator('[value="max"]')).toHaveCount(0);
    await effort.selectOption('high');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('.provider')).toContainText('High effort');
    await page.getByText('Regenerate', { exact: true }).click();
    await expect(page.locator('article')).toHaveText('Claude fixture sonnet high');
    const s = await snapshot(page);
    expect(s.runs.map((r) => [r.providerId, r.modelId, r.reasoningEffort])).toEqual([
      ['claude', 'opus', 'max'],
      ['claude', 'sonnet', 'high'],
    ]);
    await page.getByText('New session', { exact: true }).click();
    await expect(model).toHaveValue('');
    await expect(effort).toHaveValue('');
    await model.selectOption('codex-model');
    await effort.selectOption('xhigh');
    await create(page, 'Codex model');
    await expect(page.locator('article')).toHaveText('Fixture answer codex-model xhigh');
    const codex = await snapshot(page);
    const { origin } = new URL(app.url);
    const catalog = await page.request.get(origin + '/api/v1/providers');
    expect(await catalog.text()).not.toMatch(/PRIVATE|hidden/);
    const update = (data: object, create = false) =>
      page.request.fetch(origin + '/api/v1/sessions' + (create ? '' : '/' + codex.id), {
        method: create ? 'POST' : 'PATCH',
        headers: { Origin: origin, 'Idempotency-Key': crypto.randomUUID() },
        data,
      });
    expect(
      (await update({ question: 'wrong', providerId: 'codex', modelId: 'sonnet' }, true)).status(),
    ).toBe(400);
    expect((await update({ modelId: 'opus' })).status()).toBe(400);
    expect((await update({ modelId: 'codex-small', reasoningEffort: 'xhigh' })).status()).toBe(400);
    expect((await update({ modelId: 'codex-small' })).ok()).toBeTruthy();
    expect((await snapshot(page)).reasoningEffort).toBeNull();
  } finally {
    await app.stop();
    rmSync(home, { recursive: true });
  }
});

test('A title edit preserves default-model effort when the provider is offline', async ({
  page,
}) => {
  const home = temp();
  const s = createSession({
    question: 'Keep my effort',
    providerId: 'claude',
    reasoningEffort: 'high',
  });
  const db = database(home);
  new Store(db).save(s);
  db.close();
  const app = await serve(home, {
    DFS_PROVIDER: 'codex',
    DFS_CODEX_BIN: resolve('tests/fixtures/codex.mjs'),
  });
  try {
    await page.goto(app.url);
    await page.getByTitle('Session settings').click();
    await expect(page.getByLabel('Reasoning effort')).toHaveValue('high');
    await page.getByLabel('Title', { exact: true }).fill('New title');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect.poll(async () => (await snapshot(page)).title).toBe('New title');
    expect((await snapshot(page)).reasoningEffort).toBe('high');
  } finally {
    await app.stop();
    rmSync(home, { recursive: true });
  }
});
