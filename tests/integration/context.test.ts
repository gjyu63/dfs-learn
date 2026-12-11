import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSession, append, enqueue, finish } from '../../packages/learning-core/tree.ts';
import { build } from '../../packages/context-builder/index.ts';
test('context preserves direct parent, excludes unrelated branches and records clipping', () => {
  const s = createSession({ question: 'objective', providerId: 'mock' });
  function answer(id: string, markdown: string) {
    const r = enqueue(s, id);
    r.state = 'running';
    finish(s, r, { markdown, sources: [] });
  }
  answer(s.rootNodeId, 'old'.repeat(9000));
  const n = append(s, s.rootNodeId, 'parent');
  answer(n.id, 'close');
  append(s, n.id, 'hidden');
  append(s, n.id, 'deferred').understanding = 'blackbox';
  const current = append(s, n.id, 'current');
  const r = enqueue(s, current.id);
  const { prompt, manifest } = build(s, r, 2400);
  assert(prompt.length <= 2400);
  assert.match(prompt, /truncated/);
  assert.match(prompt, /close/);
  assert.match(prompt, /blackbox/);
  assert.doesNotMatch(prompt, /hidden/);
  assert.deepEqual(manifest.truncated, [s.rootNodeId]);
  assert.throws(() => build(s, r, 5), /budget/);
});
