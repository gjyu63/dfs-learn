import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

const launcher = fileURLToPath(
  new URL('../../.agents/skills/dfs/scripts/dfs.mjs', import.meta.url),
);

function isolated(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'dfs-chats-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const env = { ...process.env, DFS_SKILL_HOME: home };
  for (const name of ['CODEX_THREAD_ID', 'CLAUDE_CODE_SESSION_ID', 'COPILOT_AGENT_SESSION_ID']) {
    delete (env as NodeJS.ProcessEnv)[name];
  }
  const run = (
    thread: string | NodeJS.ProcessEnv,
    action: string,
    input = {},
    failure?: RegExp,
  ) => {
    const result = spawnSync(process.execPath, [launcher, ...action.split(' ')], {
      env: { ...env, ...(typeof thread === 'string' ? { CODEX_THREAD_ID: thread } : thread) },
      input: JSON.stringify(input),
      encoding: 'utf8',
    });
    if (failure) {
      assert.equal(result.status, 1);
      assert.match(result.stderr, failure);
      return;
    }
    assert.equal(result.status, 0, result.stderr);
    return action.endsWith('tree') ? result.stdout.trimEnd() : JSON.parse(result.stdout);
  };
  return Object.assign(run, { home });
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

const clients = [
  ['codex', 'CODEX_THREAD_ID', 'codex resume ', 'codex'],
  ['claude', 'CLAUDE_CODE_SESSION_ID', 'claude --resume ', 'claude'],
  ['copilot', 'COPILOT_AGENT_SESSION_ID', 'copilot --resume=', 'copilot -i'],
] as const;

test('each client keeps independent desktop and CLI branches even when all UUIDs coincide', (t) => {
  const run = isolated(t);
  const parent = randomUUID(),
    child = randomUUID(),
    leaf = randomUUID();
  const sensitive = 'PRIVATE $(echo bad) "a"';
  for (const [host, variable, resume, start] of clients) {
    const root = { [variable]: parent },
      branch = { [variable]: child },
      end = { [variable]: leaf };
    const desktop = '--host ' + host + ' ';
    const terminal = desktop + '--cli ';
    const prepared = run(root, desktop + 'prepare', {
      root: host,
      question: sensitive,
      context: 'SECRET',
    });
    assert.equal(prepared.parent.host, host);
    assert.ok(!JSON.stringify(prepared).includes('PRIVATE'));
    assert.ok(!JSON.stringify(prepared).includes('SECRET'));
    for (const [other, key] of clients) {
      if (other !== host) run({ [key]: child }, 'join ' + prepared.ticket, {}, /Unknown handoff/);
    }
    if (host === 'codex') {
      assert.equal(prepared.parent.url, 'codex://threads/' + parent);
      assert.ok(prepared.prompt.startsWith('$dfs join ' + prepared.ticket));
    } else {
      const url = new URL(prepared.newChat);
      const claude = host === 'claude';
      assert.equal(
        url.protocol + '//' + url.host + url.pathname,
        claude ? 'claude://code/new' : 'ghapp://session/new',
      );
      assert.equal(url.searchParams.get(claude ? 'q' : 'prompt'), '/dfs join ' + prepared.ticket);
      assert.equal(prepared.parent.url, undefined);
    }
    const joined = run(branch, 'join ' + prepared.ticket);
    assert.equal(joined.context, 'SECRET');
    assert.equal(joined.child.question, sensitive);
    assert.equal(joined.child.path, '1');
    const tree = run(branch, desktop + 'tree');
    assert.equal(tree.split('\n').length, 2);
    const dest = run(branch, desktop + 'back').destination;
    assert.equal(dest.thread, parent);
    if (host === 'claude') assert.equal(dest.desktopResume, 'claude --desktop --resume ' + parent);
    if (host === 'copilot') assert.ok(tree.includes('DFS-' + parent.slice(-12)));
    if (host !== 'codex') assert.ok(!tree.includes('codex://'));

    const next = run(branch, terminal + 'prepare', { question: 'PRIVATE cli', context: 'SECRET' });
    assert.ok(next.launch.startsWith(start + ' "'));
    assert.ok(next.launch.includes('join ' + next.ticket));
    assert.doesNotMatch(next.launch, /PRIVATE|SECRET|\$/);
    assert.equal(next.newChat, undefined);
    assert.equal(run(end, terminal + 'join ' + next.ticket).child.path, '1.1');
    const cliTree = run(end, terminal + 'tree');
    assert.ok(cliTree.includes(resume + parent));
    assert.ok(!cliTree.includes('://'));
    assert.equal(
      run(end, terminal + 'resolve', { note: 'clear' }).destination.resume,
      resume + child,
    );
    assert.equal(run(root, desktop + 'goto 1.1').destination.status, 'resolved');
    assert.equal(run(branch, desktop + 'blackbox', { note: 'assumed' }).destination.thread, parent);
    assert.equal(run(root, terminal + 'synthesize').knowledge[0].status, 'blackbox');
    assert.equal(run(branch, terminal + 'reopen').current.status, 'open');
  }
});

test('ambiguous environments fail closed, and a verified ID can fill a missing variable', (t) => {
  const run = isolated(t);
  const id = randomUUID(),
    other = randomUUID();
  const nested = { CODEX_THREAD_ID: id, CLAUDE_CODE_SESSION_ID: other };
  run(nested, 'prepare', { question: 'ambiguous' }, /Multiple/);
  run(nested, '--host claude --session ' + id + ' tree', {}, /conflicts/);
  run({}, '--host copilot --session invalid tree', {}, /UUID/);
  run({}, '--host unknown tree', {}, /--host/);
  run(nested, '--host claude prepare', { question: 'why?' });
  const tree = run({}, '--host claude --session ' + other + ' tree');
  assert.ok(tree.includes(other));
  run(nested, '--host codex tree', {}, /No DFS tree/);
});

test('existing unprefixed Codex sessions remain navigable after adding hosts', (t) => {
  const run = isolated(t);
  const id = randomUUID();
  const db = new DatabaseSync(join(run.home, 'dfs.sqlite'));
  db.exec(
    'CREATE TABLE nodes(thread TEXT UNIQUE, root TEXT, parent TEXT, path TEXT, ticket TEXT UNIQUE, question TEXT, context TEXT, status TEXT, note TEXT, UNIQUE(root,path))',
  );
  db.prepare(
    "INSERT INTO nodes(thread,root,path,question,status) VALUES(?,?,'0','Legacy root','resolved')",
  ).run(id, id);
  db.close();
  assert.equal(run(id, 'goto 0').destination.status, 'resolved');
  assert.ok(run(id, '--cli tree').includes('codex resume ' + id));
  run({ COPILOT_AGENT_SESSION_ID: id }, 'tree', {}, /No DFS tree/);
});
