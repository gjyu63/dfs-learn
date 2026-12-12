import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { Agency } from '../../packages/agent-providers/agency.ts';
import { temp } from '../e2e/server.ts';

test('Agency CP isolates each headless run and only commits a validated response', async () => {
  const home = temp();
  const fixture = process.env.DFS_TEST_AGENCY_FIXTURE || resolve('tests/fixtures/agency.mjs');
  const provider = new Agency(home, fixture, fixture);
  try {
    assert.equal((await new Agency(home, './agency').checkAvailability()).available, false);
    assert.equal(
      (await new Agency(home, fixture, resolve(home, 'missing-engine')).checkAvailability())
        .available,
      false,
    );
    assert.equal((await provider.checkAvailability()).available, true);
    for (const [prompt, expected] of Object.entries({
      ok: 'completed',
      project: 'completed',
      suggest: 'suggested',
      invalid: 'failed',
      schema: 'failed',
      error: 'failed',
      large: 'failed',
      hang: 'cancelled',
    })) {
      const events = [];
      for await (const event of provider.generate(
        {
          runId: 'fixture',
          prompt,
          modelId: 'fixture-model',
          timeoutMs: 2000,
          suggestionsOnly: prompt === 'suggest',
          workspacePath: prompt === 'project' ? home : null,
        },
        prompt === 'hang' ? AbortSignal.timeout(350) : new AbortController().signal,
      ))
        events.push(event);
      const last = events.at(-1);
      assert.equal(last?.type, expected, prompt);
      if (last?.type === 'completed')
        assert.equal(last.answer.markdown, 'Agency fixture fixture-model');
      if (prompt === 'error' && last?.type === 'failed') assert.equal(last.code, 'auth');
      assert(!JSON.stringify(events).includes('PRIVATE'));
      assert.deepEqual(readdirSync(home), []);
    }
    mkdirSync(resolve(home, '.git'));
    const unsafe = provider.generate(
      { runId: 'unsafe', prompt: 'ok', modelId: null, workspacePath: null, timeoutMs: 2000 },
      new AbortController().signal,
    );
    const unsafeEvents = [];
    for await (const event of unsafe) unsafeEvents.push(event);
    assert.deepEqual(
      unsafeEvents.map((e) => e.type),
      ['failed'],
    );
    assert.deepEqual(readdirSync(home), ['.git']);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test(
  'installed Agency forwards the full turn to a synthetic Copilot engine',
  {
    skip: !process.env.DFS_TEST_REAL_AGENCY_BIN,
  },
  async () => {
    const home = temp(),
      project = temp();
    const provider = new Agency(
      home,
      process.env.DFS_TEST_REAL_AGENCY_BIN,
      process.env.DFS_TEST_AGENCY_FIXTURE || resolve('tests/fixtures/agency.mjs'),
    );
    try {
      assert.equal((await provider.checkAvailability()).available, true);
      for (const workspacePath of [null, project]) {
        const marker = 'DFS_CHILD_' + randomUUID();
        const events = [];
        for await (const event of provider.generate(
          {
            runId: randomUUID(),
            prompt: marker,
            workspacePath,
            modelId: null,
            timeoutMs: 20000,
          },
          AbortSignal.timeout(20000),
        ))
          events.push(event);
        const last = events.at(-1);
        assert(last?.type === 'completed');
        assert.equal(last.answer.markdown, marker);
        assert.deepEqual(readdirSync(home), []);
      }
    } finally {
      rmSync(home, { recursive: true, force: true });
      rmSync(project, { recursive: true, force: true });
    }
  },
);
