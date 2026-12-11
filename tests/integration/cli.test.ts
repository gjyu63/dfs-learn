import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, rmSync, symlinkSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { temp } from '../e2e/server.ts';
import { Codex, diagnose } from '../../packages/agent-providers/codex.ts';
test('spawn, split UTF-8, redaction, exit and schema gates, cleanup', async () => {
  const home = temp(),
    provider = new Codex(home, resolve('tests/fixtures/codex.mjs'));
  for (const mode of [
    'ok',
    'invalid',
    'duplicate',
    'short',
    'extra',
    'malformed',
    'nonzero',
    'missing',
    'oversized',
    'failure',
    'incomplete',
    'hang',
  ]) {
    const events = [];
    const signal = mode === 'hang' ? AbortSignal.timeout(300) : new AbortController().signal;
    for await (const event of provider.generate(
      {
        prompt: mode,
        suggestionsOnly: mode === 'extra',
        runId: 'id',
        workspacePath: null,
        modelId: null,
        timeoutMs: 3000,
      },
      signal,
    ))
      events.push(event);
    assert.equal(
      events.at(-1)?.type,
      mode === 'ok' ? 'completed' : mode === 'hang' ? 'cancelled' : 'failed',
      mode,
    );
    assert(!JSON.stringify(events).includes('PRIVATE'));
    assert.deepEqual(readdirSync(home), []);
  }
  rmSync(home, { recursive: true });
});
test('executable disappears between preflight and spawn', async () => {
  const home = temp(),
    provider = new Codex(home, resolve('tests/fixtures/codex.mjs'));
  assert.equal((await provider.checkAvailability()).available, true);
  provider.info!.file = resolve(home, 'missing');
  const events = [];
  for await (const e of provider.generate(
    { prompt: 'ok', modelId: null, workspacePath: null, runId: 'id', timeoutMs: 500 },
    new AbortController().signal,
  ))
    events.push(e);
  assert.deepEqual(
    events.map((e) => e.type),
    ['failed'],
  );
  assert.deepEqual(readdirSync(home), []);
  rmSync(home, { recursive: true });
});

test('CLI preflight rejects relative overrides and pins a canonical executable', () => {
  assert.throws(() => diagnose('./codex'), /absolute/);
  const home = temp();
  try {
    const shim = resolve(home, 'codex'),
      fixture = resolve('tests/fixtures/codex.mjs');
    symlinkSync(fixture, shim);
    assert.equal(diagnose(shim).file, realpathSync(fixture));
  } finally {
    rmSync(home, { recursive: true });
  }
});
