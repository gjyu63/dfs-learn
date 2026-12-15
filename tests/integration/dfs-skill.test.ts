import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

const launcher = fileURLToPath(
  new URL('../../.agents/skills/dfs/scripts/dfs.mjs', import.meta.url),
);

function isolated(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'dfs-chats-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  return (thread: string, action: string, input = {}, failure?: RegExp) => {
    const result = spawnSync(process.execPath, [launcher, ...action.split(' ')], {
      env: { ...process.env, DFS_SKILL_HOME: home, CODEX_THREAD_ID: thread },
      input: JSON.stringify(input),
      encoding: 'utf8',
    });
    if (failure) {
      assert.equal(result.status, 1);
      assert.match(result.stderr, failure);
      return;
    }
    assert.equal(result.status, 0, result.stderr);
    return action === 'tree' ? result.stdout.trimEnd() : JSON.parse(result.stdout);
  };
}

test('DFS handoff works in either order and cannot steal, duplicate or leak a branch', (t) => {
  const run = isolated(t);
  const root = randomUUID(),
    one = randomUUID(),
    two = randomUUID(),
    other = randomUUID();
  const question = 'Why? ](https://example.org)\n- fake';
  const { ticket, prompt } = run(root, 'prepare', { root: 'Storage', question, context: 'WAL' });
  assert.ok(!prompt.includes(question));
  assert.ok(prompt.includes(ticket));
  assert.ok(!run(root, 'tree').includes('Why'));
  const first = run(one, 'join ' + ticket);
  assert.equal(first.child.question, question);
  assert.equal(first.context, 'WAL');
  assert.equal(first.parent.thread, root);
  assert.deepEqual(run(root, 'link ' + ticket + ' ' + one), first);
  run(other, 'join ' + ticket, {}, /another chat/);
  run(root, 'cancel ' + ticket, {}, /No pending/);
  const next = run(root, 'prepare', { question: 'second' });
  run(other, 'link ' + next.ticket + ' ' + two, {}, /Unknown handoff/);
  run(root, 'link ' + next.ticket + ' ' + one, {}, /already part/);
  assert.equal(run(root, 'link ' + next.ticket + ' ' + two).child.path, '2');
  assert.equal(run(two, 'join ' + next.ticket).child.path, '2');
  const tree = run(one, 'tree');
  assert.equal(tree.split('\n').length, 3);
  assert.ok(tree.includes('\\]\\(https://example.org\\)'));
  assert.ok(tree.includes('codex://threads/' + one + ') ◀'));
  assert.ok(tree.indexOf('Why') < tree.indexOf('second'));
  const pending = run(other, 'prepare', { question: 'different tree' });
  run(other, 'cancel ' + pending.ticket);
  run(randomUUID(), 'join ' + pending.ticket, {}, /Unknown handoff/);
  run(other, 'goto 1', {}, /Unknown node/);
  assert.ok(!run(other, 'tree').includes('Storage'));
  run('', 'tree', {}, /CODEX_THREAD_ID/);
  run(root, 'prepare', { question: '  ' }, /required/);
});

test('DFS persists a five-level path, backtracks and synthesizes only accepted direct children', (t) => {
  const run = isolated(t);
  const chats = Array.from({ length: 6 }, () => randomUUID());
  const [root, first, second] = chats;
  for (let i = 1; i < chats.length; i++) {
    const { ticket } = run(chats[i - 1], 'prepare', { question: 'q' + i, context: 'quote' + i });
    assert.equal(run(chats[i], 'join ' + ticket).child.path, Array(i).fill(1).join('.'));
  }
  const sibling = randomUUID();
  const { ticket } = run(first, 'prepare', { question: 'sibling' });
  run(sibling, 'join ' + ticket);
  assert.equal(run(sibling, 'goto 1.1.1.1.1').destination.thread, chats[5]);
  assert.equal(run(chats[5], 'goto 0').destination.thread, root);
  assert.equal(run(second, 'back').destination.thread, first);
  assert.equal(run(second, 'back').current.status, 'open');
  const returned = run(second, 'blackbox', { note: 'assume q2' });
  assert.equal(returned.context, 'quote2');
  assert.equal(returned.destination.thread, first);
  assert.equal(returned.openBelow, 3);
  assert.equal(run(first, 'synthesize').current.status, 'open');
  assert.deepEqual(run(first, 'synthesize').knowledge, [
    { question: 'q2', status: 'blackbox', note: 'assume q2' },
  ]);
  assert.deepEqual(run(root, 'synthesize').knowledge, []);
  assert.equal(run(sibling, 'resolve', { note: 'understood' }).destination.thread, first);
  assert.equal(run(first, 'synthesize').knowledge[1].status, 'resolved');
  assert.equal(run(second, 'reopen').destination, null);
  assert.deepEqual(run(first, 'synthesize').knowledge, [
    { question: 'sibling', status: 'resolved', note: 'understood' },
  ]);
  assert.equal(run(first, 'resolve', {}).openBelow, 4);
  assert.equal(run(root, 'back').destination, null);
  assert.equal(run(root, 'back').current.status, 'open');
  assert.equal(run(root, 'resolve', {}).destination, null);
});
