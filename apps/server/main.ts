import { Tickets, listenForLauncher } from './handoff.ts';
import { Workspaces } from './workspaces.ts';
import { recover } from './recovery.ts';
import { Manager } from './manager.ts';
import { Claude } from '../../packages/agent-providers/claude.ts';
import { Agency } from '../../packages/agent-providers/agency.ts';
import { Codex } from '../../packages/agent-providers/codex.ts';
import { api, errors } from './api.ts';
import { Store } from './store.ts';
import express from 'express';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { database } from '../../packages/learning-core/db.ts';
import { Mock } from '../../packages/agent-providers/index.ts';

process.umask(0o077);
const home = resolve(process.env.DFS_LEARN_HOME || resolve(homedir(), '.dfs-learn'));
const db = database(home);
const mode = process.env.DFS_PROVIDER || 'codex';
if (!['mock', 'codex'].includes(mode)) throw Error('Unknown provider');
// Mock mode is isolated, so a demo can never accidentally spend model quota.
const providers =
  mode === 'mock'
    ? [new Mock(process.env.DFS_MOCK_SCRIPT?.split(','))]
    : [
        new Codex(home, process.env.DFS_CODEX_BIN || undefined),
        new Claude(home, process.env.DFS_CLAUDE_BIN || undefined),
        new Agency(home, process.env.DFS_AGENCY_BIN || undefined),
      ];
const app = express();
const secret = () => randomBytes(32).toString('hex');
const tickets = new Tickets(),
  cookie = secret();
let cookieName: string;
let closeLauncher: (() => void) | undefined;
let origin: string;
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy':
      "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store',
  });
  if (
    'http://' + req.headers.host !== origin ||
    (req.headers.origin && req.headers.origin !== origin)
  )
    return res.sendStatus(403);
  next();
});
app.get('/health', (_, res) => res.json({ ready: true }));
app.use(express.static(resolve(import.meta.dirname, '../web/dist')));
app.use('/api/v1', (req, res, next) => {
  if (
    req.method !== 'GET' &&
    (req.headers.origin !== origin ||
      !(
        req.is('application/json') ||
        (req.method === 'POST' &&
          req.path === '/books' &&
          (req.is('application/pdf') || req.is('application/epub+zip')))
      ))
  )
    return res.sendStatus(403);
  next();
});
const json = express.json({ limit: '64kb' });
app.post('/api/v1/login', json, (req, res) => {
  const item = tickets.take(req.body?.ticket);
  if (!item) return res.sendStatus(403);
  res
    .cookie(cookieName, cookie, { httpOnly: true, sameSite: 'strict', path: '/api/v1' })
    .json(item);
});
app.use('/api/v1', (req, res, next) => {
  if (!req.headers.cookie?.split('; ').includes(cookieName + '=' + cookie))
    return res.sendStatus(401);
  next();
});
app.post('/api/v1/books/:id/index', express.json({ limit: '2mb' }));
app.use('/api/v1', json);
const store = new Store(db);
const lease = recover(home, store);
const manager = new Manager(store, providers, new Workspaces(db, home));
await manager.checkProviders();
app.get('/api/v1/providers', (_, res) => res.json(manager.availability));
app.post('/api/v1/providers/check', async (_, res) => res.json(await manager.checkProviders()));
app.use('/api/v1', api(store, manager));
app.use(errors);
const server = app.listen(Number(process.env.PORT || 0), '127.0.0.1', () => {
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('Cannot bind server');
  origin = 'http://127.0.0.1:' + address.port;
  cookieName = 'dfs-' + address.port;
  closeLauncher = listenForLauncher(
    home,
    origin,
    mode,
    tickets,
    () => console.log(tickets.issue(origin)),
    shutdown,
  );
});

let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  closeLauncher?.();
  server.close();
  server.closeAllConnections();
  for (const controller of manager.controllers.values()) controller.abort();
  await manager.tail;
  lease.close();
  db.close();
  process.exit(0);
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
