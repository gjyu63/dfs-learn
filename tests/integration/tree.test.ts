import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  append,
  createSession,
  remove,
  restore,
  live,
  enqueue,
  finish,
} from '../../packages/learning-core/tree.ts';
test('nested deletion groups, fallback selection and stable sibling order', () => {
  const s = createSession({ providerId: 'mock', question: 'root' });
  const a = append(s, s.rootNodeId, 'a'),
    b = append(s, a.id, 'b');
  const first = remove(s, b.id);
  const c = append(s, a.id, 'c');
  assert.equal(c.position, 1);
  const run = enqueue(s, c.id);
  run.state = 'running';
  const second = remove(s, a.id);
  finish(s, run, { markdown: 'late', sources: [] });
  assert.equal(s.revisions.length, 0);
  assert.equal(s.activeNodeId, s.rootNodeId);
  assert.throws(() => restore(s, first));
  restore(s, second);
  assert.throws(() => live(s, b.id));
  restore(s, first);
  assert.equal(live(s, b.id), b);
  assert.throws(() => remove(s, s.rootNodeId));
  assert.throws(() => append(s, null, 'another root'));
});
