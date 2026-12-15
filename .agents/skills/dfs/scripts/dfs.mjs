#!/usr/bin/env node
// Each chat selects itself. Navigation never changes a shared "active" pointer.
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';
import { hostSession } from './hosts.mjs';

const home = process.env.DFS_SKILL_HOME || join(homedir(), '.dfs-learn', 'threads');

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function field(value, limit) {
  check(
    typeof value === 'string' && value.trim().length <= limit,
    `Expected at most ${limit} characters`,
  );
  return value.trim();
}

function input() {
  const data = JSON.parse(readFileSync(0, 'utf8'));
  check(data && typeof data === 'object' && !Array.isArray(data), 'Expected a JSON object');
  return data;
}

function render(rows, { current, target }) {
  const symbols = { open: '○', resolved: '✓', blackbox: '◐' };
  return rows
    .map((node) => {
      const depth = node.path === '0' ? 0 : node.path.split('.').length;
      const title = node.question
        .replace(/\s+/g, ' ')
        .slice(0, 120)
        .replace(/[\\`*_{}[\]()<>!~|&$]/g, '\\$&');
      const dest = target(node);
      const label = `${node.path} ${title}`;
      const link = dest.url
        ? `[${label}](${dest.url})`
        : label + ' · `' + (dest.marker ?? dest.desktopResume ?? dest.resume) + '`';
      return (
        '  '.repeat(depth) +
        '- ' +
        symbols[node.status] +
        ' ' +
        link +
        (node.thread === current ? ' ◀' : '')
      );
    })
    .join('\n');
}

function run(db, agent, [command, ...args]) {
  const { current, target } = agent;
  db.exec(`
    CREATE TABLE IF NOT EXISTS nodes (
      thread TEXT UNIQUE, root TEXT NOT NULL, parent TEXT REFERENCES nodes(thread),
      path TEXT, ticket TEXT UNIQUE, question TEXT NOT NULL, context TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open', note TEXT NOT NULL DEFAULT '',
      UNIQUE(root, path)
    );
  `);
  const get = (thread) => db.prepare('SELECT * FROM nodes WHERE thread=?').get(thread);
  let here = get(current);

  // The new chat can start before create_thread returns to its parent.
  // Both sides may finish the same handoff, but it can bind only once.
  if (command === 'join' || command === 'link') {
    check(args.length === (command === 'join' ? 1 : 2), 'Invalid handoff');
    const ticket = args[0];
    const thread = command === 'join' ? current : agent.key(args[1]);
    const node = db.prepare('SELECT * FROM nodes WHERE ticket=?').get(ticket);
    check(
      node && agent.owns(node.parent) && (command === 'join' || current === node.parent),
      'Unknown handoff for this chat',
    );
    check(!node.thread || node.thread === thread, 'Already linked to another chat');
    const parent = get(node.parent);
    if (!node.thread) {
      check(!get(thread), 'Chat is already part of a tree');
      const { n } = db
        .prepare('SELECT count(thread) AS n FROM nodes WHERE parent=?')
        .get(node.parent);
      const path = (parent.path === '0' ? '' : parent.path + '.') + (n + 1);
      db.prepare('UPDATE nodes SET thread=?, path=? WHERE ticket=?').run(thread, path, ticket);
    }
    return { child: target(get(thread)), parent: target(parent), context: node.context };
  }

  if (command === 'prepare') {
    check(!args.length, 'Unexpected arguments');
    const data = input();
    const question = field(data.question, 4000);
    check(question, 'A question is required');
    const context = field(data.context ?? '', 4000);
    if (!here) {
      const title = field(data.root ?? '', 200) || 'Main conversation';
      db.prepare("INSERT INTO nodes(thread,root,path,question) VALUES(?,?,'0',?)").run(
        current,
        current,
        title,
      );
      here = get(current);
    }
    const ticket = randomUUID();
    db.prepare('INSERT INTO nodes(root,parent,ticket,question,context) VALUES(?,?,?,?,?)').run(
      here.root,
      current,
      ticket,
      question,
      context,
    );
    return { ...agent.branch(ticket), parent: target(here) };
  }
  if (command === 'cancel') {
    check(
      args.length === 1 &&
        db
          .prepare('DELETE FROM nodes WHERE ticket=? AND parent=? AND thread IS NULL')
          .run(args[0], current).changes,
      'No pending handoff for this chat',
    );
    return { cancelled: true };
  }
  check(here, 'No DFS tree in this chat yet. Start with a DFS question.');
  if (command === 'goto') {
    const dest =
      args.length === 1 &&
      db.prepare('SELECT * FROM nodes WHERE root=? AND path=?').get(here.root, args[0]);
    check(dest, 'Unknown node in this tree');
    return { destination: target(dest) };
  }
  check(!args.length, 'Unexpected arguments');
  const children = db.prepare(
    'SELECT * FROM nodes WHERE parent=? AND thread IS NOT NULL ORDER BY rowid',
  );
  if (command === 'tree') {
    const nodes = db
      .prepare('SELECT * FROM nodes WHERE root=? AND thread IS NOT NULL')
      .all(here.root);
    const order = (a, b) => a.path.localeCompare(b.path, 'en', { numeric: true });
    return render(nodes.sort(order), agent);
  }
  if (command === 'synthesize') {
    const knowledge = children
      .all(current)
      .filter((n) => n.status !== 'open')
      .map(({ question, status, note }) => ({ question, status, note }));
    return { current: target(here), knowledge };
  }

  const statuses = new Map([
    ['resolve', 'resolved'],
    ['blackbox', 'blackbox'],
    ['reopen', 'open'],
  ]);
  check(command === 'back' || statuses.has(command), 'Unknown DFS action');
  if (statuses.has(command)) {
    const note = command === 'reopen' ? '' : field(input().note ?? '', 1000);
    db.prepare('UPDATE nodes SET status=?, note=? WHERE thread=?').run(
      statuses.get(command),
      note,
      current,
    );
    here = get(current);
  }
  const parent = here.parent && command !== 'reopen' ? get(here.parent) : null;
  const { openBelow } = db
    .prepare(
      `SELECT count(*) AS openBelow FROM nodes
    WHERE root=? AND thread<>? AND status='open' AND path LIKE ?`,
    )
    .get(here.root, current, here.path === '0' ? '%' : here.path + '.%');
  return {
    current: target(here),
    destination: parent && target(parent),
    context: here.context,
    openBelow,
  };
}

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { host: { type: 'string' }, session: { type: 'string' }, cli: { type: 'boolean' } },
  });
  const agent = hostSession(values, process.env);
  process.umask(0o077);
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(home, 'dfs.sqlite'));
  try {
    db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; BEGIN IMMEDIATE');
    const result = run(db, agent, positionals);
    db.exec('COMMIT');
    console.log(typeof result === 'string' ? result : JSON.stringify(result));
  } finally {
    db.close();
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
