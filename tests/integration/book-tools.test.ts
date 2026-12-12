import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { openBookTools } from '../../packages/agent-providers/book-tools.ts';
import { bookLimits as limits } from '../../packages/contracts/index.ts';

test('Book MCP scopes pages to one session, bounds excerpts and shares limits across connections', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(
    'CREATE TABLE book_text(sessionId TEXT,page INTEGER,text TEXT,location TEXT,PRIMARY KEY(sessionId,page))',
  );
  const insert = db.prepare('INSERT INTO book_text VALUES (?,?,?,NULL)');
  insert.run('other', 1, 'secret');
  for (let i = 1; i <= 8; i++) insert.run('book', i, 'Chapter ' + i + ' ' + 'a'.repeat(3500));
  db.prepare('UPDATE book_text SET text=? WHERE sessionId=? AND page=1').run(
    'İ'.repeat(100) + 'N[ee]dle',
    'book',
  );
  const location = { section: 4, offset: 51, title: 'Private chapter title' };
  db.prepare("UPDATE book_text SET location=? WHERE sessionId='book' AND page IN (3,8)").run(
    JSON.stringify(location),
  );
  const abort = new AbortController();
  const tools = await openBookTools(db, 'book', 8, abort.signal, () => {});
  const a = new Client({ name: 'one', version: '1' }),
    b = new Client({ name: 'two', version: '1' });
  try {
    const url = new URL(tools.url);
    assert.equal((await fetch(url.origin)).status, 404);
    assert.equal((await fetch(url, { headers: { Origin: 'https://example.org' } })).status, 404);
    for (const c of [a, b]) await c.connect(new StreamableHTTPClientTransport(url));
    assert.deepEqual((await a.listTools()).tools.map((t) => t.name).sort(), [
      'read_page',
      'search_book',
    ]);
    async function call(c: Client, name: string, args: Record<string, unknown>) {
      const r = await c.callTool({ name, arguments: args });
      assert(!r.isError);
      return JSON.parse((r.content as { text: string }[])[0].text);
    }
    assert((await a.callTool({ name: 'read_page', arguments: { page: 9 } })).isError);
    assert.deepEqual((await call(a, 'search_book', { query: 'secret' })).hits, []);
    const hits = (await call(a, 'search_book', { query: 'CHAPTER', from_page: 3 })).hits;
    assert.deepEqual(
      hits.map((h: { page: number }) => h.page),
      [3, 4, 5, 6],
    );
    assert.equal(hits[0].snippet.length, limits.snippet);
    assert(!JSON.stringify(hits).includes(location.title));
    assert.deepEqual(tools.activity.locations?.[3], location);
    const unicode = await call(a, 'search_book', { query: 'n[ee]dle' });
    assert.deepEqual(unicode.hits, [{ page: 1, offset: 35, snippet: 'İ'.repeat(65) + 'N[ee]dle' }]);
    for (let i = 3; i < limits.searches; i++) await call(a, 'search_book', { query: 'no results' });
    assert.match((await call(b, 'search_book', { query: 'Chapter' })).error, /limit/);
    const first = await call(b, 'read_page', { page: 8 });
    assert.equal(first.excerpt.length, limits.excerpt);
    assert(!JSON.stringify(first).includes(location.title));
    assert.deepEqual(tools.activity.locations?.[8], location);
    const next = await call(a, 'read_page', { page: 8, offset: first.nextOffset });
    assert.equal(next.nextOffset, null);
    for (let i = 2; i < limits.reads; i++) await call(a, 'read_page', { page: 8 });
    assert.match((await call(b, 'read_page', { page: 2 })).error, /limit/);
    assert.deepEqual(tools.activity.pages, [1, 3, 4, 5, 6, 8]);
    assert.equal(tools.activity.reads.length, limits.reads);
    assert.equal(tools.activity.searches.length, limits.searches);
    abort.abort();
    await assert.rejects(fetch(url));
  } finally {
    await a.close();
    await b.close();
    tools.close();
    db.close();
  }
});
