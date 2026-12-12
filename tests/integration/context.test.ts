import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSession, append, enqueue, finish } from '../../packages/learning-core/tree.ts';
import { Claude } from '../../packages/agent-providers/claude.ts';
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

test('the prompt limit includes Claude workspace instructions before clipping', () => {
  const s = createSession({
    question: 'Objective',
    providerId: 'claude',
    workspaceId: crypto.randomUUID(),
  });
  const parent = enqueue(s, s.rootNodeId);
  parent.state = 'running';
  finish(s, parent, { markdown: 'an example '.repeat(1000), sources: [] });
  const child = enqueue(s, append(s, s.rootNodeId, 'What happens next?').id);
  const extra = new Claude('/tmp').workspaceInstructions(
    '/home/projects/' + 'long-directory/'.repeat(40),
  );
  const { prompt, manifest } = build(s, child, 3200, extra);
  assert.ok(prompt.length <= 3200);
  assert.ok(prompt.endsWith(extra));
  assert.deepEqual(manifest.truncated, [s.rootNodeId]);
  assert.throws(() => build(s, child, 3200, extra.repeat(5)), /budget/);
});

test('PDF branches carry their page and quotation without other book discussions or geometry', () => {
  const s = createSession({ question: 'A book.pdf', providerId: 'mock' });
  s.book = { name: s.title };
  s.title = 'Renamed title';
  function passage(text: string, index: number) {
    const node = append(s, s.rootNodeId, 'Explain this passage');
    const p = { x: 12, y: 18 };
    node.bookQuote = {
      text,
      pages: [{ index, quads: [{ upperLeft: p, lowerLeft: p, upperRight: p, lowerRight: p }] }],
    };
    return node;
  }
  const first = passage('unrelated sensitive quote', 0);
  const answer = enqueue(s, first.id);
  answer.state = 'running';
  finish(s, answer, { markdown: 'unrelated sensitive answer', sources: [] });
  first.understanding = 'resolved';
  const second = passage('a stack remembers', 8);
  for (const n of [second, append(s, second.id, 'Why?')]) {
    const { prompt, manifest } = build(s, enqueue(s, n.id));
    assert.match(prompt, /"pages":\[9\],"quotation":"a stack remembers"/);
    assert.match(prompt, /Renamed title/);
    assert.doesNotMatch(prompt, /A book.pdf|unrelated sensitive|upperLeft|quads/);
    assert.equal(manifest.bookQuoteNodeId, second.id);
    assert.deepEqual(manifest.children, []);
  }
});
