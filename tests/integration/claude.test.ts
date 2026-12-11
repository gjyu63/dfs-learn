import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { temp } from '../e2e/server.ts';
import { Claude } from '../../packages/agent-providers/claude.ts';

test('Claude requires structured results, redacts raw output and cleans up on cancellation', async () => {
  const home = temp();
  const provider = new Claude(home, resolve('tests/fixtures/claude.mjs'));
  try {
    assert.equal((await new Claude(home, './claude').checkAvailability()).available, false);
    assert.equal((await provider.checkAvailability()).available, true);
    for (const prompt of [
      'ok',
      'project',
      'suggest',
      'invalid',
      'error',
      'nonzero',
      'malformed',
      'hang',
    ]) {
      const events = [];
      for await (const event of provider.generate(
        {
          runId: 'fixture',
          prompt,
          modelId: null,
          workspacePath: prompt === 'project' ? home : null,
          suggestionsOnly: prompt === 'suggest',
          timeoutMs: 2000,
        },
        prompt === 'hang' ? AbortSignal.timeout(250) : new AbortController().signal,
      ))
        events.push(event);
      const expected =
        prompt === 'hang'
          ? 'cancelled'
          : prompt === 'suggest'
            ? 'suggested'
            : ['ok', 'project'].includes(prompt)
              ? 'completed'
              : 'failed';
      assert.equal(events.at(-1)?.type, expected, prompt);
      assert(!JSON.stringify(events).includes('PRIVATE'));
      assert.deepEqual(readdirSync(home), []);
    }
  } finally {
    rmSync(home, { recursive: true });
  }
});
