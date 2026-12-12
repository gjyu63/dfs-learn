import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import type { DatabaseSync } from 'node:sqlite';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { bookLimits as limits, type BookActivity } from '../contracts/index.ts';

// The CLI receives a temporary capability for one book. It never needs a database path.
export async function openBookTools(
  db: DatabaseSync,
  id: string,
  total: number,
  signal: AbortSignal,
  progress: (note: string) => void,
) {
  const activity: BookActivity = { searches: [], reads: [], pages: [] };
  const evidence = new Set<number>();
  const route = '/' + randomBytes(32).toString('hex');
  const text = (data: unknown) => ({
    content: [{ type: 'text' as const, text: JSON.stringify(data) }],
  });
  const tools = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
  function remember(page: number) {
    evidence.add(page);
    activity.pages = [...evidence].sort((a, b) => a - b);
  }
  const http = createServer(async (req, res) => {
    if (signal.aborted || req.url !== route || req.headers.origin || req.headers.host !== address) {
      res.writeHead(404).end();
      return;
    }
    if (req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST' }).end();
      return;
    }
    const server = new McpServer({ name: 'dfs-book', version: '1' });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on('close', () => void server.close().catch(() => {}));
    try {
      server.registerTool(
        'search_book',
        {
          description:
            'Find a literal word or phrase anywhere in this PDF, case insensitive. Use short terms and try related terms. Returns page numbers and short snippets. Page numbers start at 1.',
          inputSchema: {
            query: z.string().trim().min(1).max(120),
            from_page: z.int().positive().max(total).optional(),
          },
          annotations: tools,
        },
        ({ query, from_page }) => {
          if (signal.aborted || activity.searches.length >= limits.searches)
            return text({ error: 'Search limit reached. Answer with evidence already available.' });
          activity.searches.push(query);
          progress('Searching book · ' + activity.searches.length + ' of ' + limits.searches);
          const hits = [];
          // Match in the original text so case folding never shifts snippet offsets.
          const term = query.normalize('NFKC').replace(/\s+/gu, ' ');
          const literal = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu');
          for (const row of db
            .prepare('SELECT page,text FROM book_text WHERE sessionId=? AND page>=? ORDER BY page')
            .iterate(id, from_page ?? 1)) {
            const page = Number(row.page),
              content = String(row.text);
            const hit = content.search(literal);
            if (hit < 0) continue;
            const offset = Math.max(0, hit - 65);
            hits.push({ page, offset, snippet: content.slice(offset, offset + limits.snippet) });
            remember(page);
            if (hits.length >= limits.results) break;
          }
          return text({ hits, searchesLeft: limits.searches - activity.searches.length });
        },
      );
      server.registerTool(
        'read_page',
        {
          description:
            'Read text from one PDF page. Use offset to continue or start near a search result. Page numbers start at 1.',
          inputSchema: {
            page: z.int().positive().max(total),
            offset: z.int().nonnegative().max(limits.pageChars).optional(),
          },
          annotations: tools,
        },
        ({ page, offset = 0 }) => {
          if (signal.aborted || activity.reads.length >= limits.reads)
            return text({ error: 'Page read limit reached. Finish with the available evidence.' });
          activity.reads.push(page);
          progress('Reading page ' + page + ' · ' + activity.reads.length + ' of ' + limits.reads);
          const content = String(
            db.prepare('SELECT text FROM book_text WHERE sessionId=? AND page=?').get(id, page)
              ?.text ?? '',
          );
          const excerpt = content.slice(offset, offset + limits.excerpt);
          if (excerpt) remember(page);
          return text({
            page,
            excerpt,
            nextOffset: offset + excerpt.length < content.length ? offset + excerpt.length : null,
            readsLeft: limits.reads - activity.reads.length,
          });
        },
      );
      await server.connect(transport);
      await transport.handleRequest(req, res);
    } catch {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
  let address = '';
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  const bound = http.address();
  if (!bound || typeof bound === 'string') throw Error('Could not start book tools');
  address = '127.0.0.1:' + bound.port;
  function close() {
    signal.removeEventListener('abort', close);
    http.close();
    http.closeAllConnections();
  }
  signal.addEventListener('abort', close, { once: true });
  if (signal.aborted) close();
  return { url: 'http://' + address + route, activity, close };
}
