import { openArchive } from '../../packages/learning-core/epub-archive.ts';
import { indexRoutes } from './book-index.ts';
import { Manager } from './manager.ts';
import { transaction } from '../../packages/learning-core/db.ts';
import { Router, raw, type ErrorRequestHandler } from 'express';
import { z } from 'zod';
import * as c from '../../packages/contracts/index.ts';
import {
  Problem,
  append,
  createSession,
  active,
  live,
  remove,
  restore,
  now,
} from '../../packages/learning-core/tree.ts';

import { Store } from './store.ts';
export const errors: ErrorRequestHandler = (e, _req, res, _next) => {
  if (e instanceof Problem) res.status(e.status).json({ error: e.message });
  else if (e instanceof z.ZodError || e.status === 400 || e.status === 413)
    res.status(400).json({ error: 'Invalid input. Check field lengths and format.' });
  else res.status(500).json({ error: 'Unable to complete this operation.' });
};
export function api(store: Store, manager: Manager) {
  const router = Router();
  indexRoutes(router, store.db);

  router.get('/workspaces', (_, res) =>
    res.json(store.db.prepare('SELECT * FROM workspaces ORDER BY approvedAt DESC').all()),
  );
  router.post('/workspaces/browse', async (req, res) => {
    const { segments } = z
      .strictObject({ segments: z.array(z.string().min(1).max(255)).max(128) })
      .parse(req.body);
    res.json(await manager.spaces.browse(segments));
  });
  router.post('/workspaces', (req, res) => {
    const { path, approved } = z
      .strictObject({ path: z.string().min(1).max(4096), approved: z.boolean() })
      .parse(req.body);
    res.json(manager.spaces.register(path, approved));
  });
  router.get('/revisions/:id/sources/:index', (req, res) => {
    const s = store.get(store.lookup(req.params.id, 'revisions'));
    const revision = s.revisions.find((a) => a.id === req.params.id)!;
    live(s, revision.nodeId);
    res.json(
      manager.spaces.open(revision, z.coerce.number().int().nonnegative().parse(req.params.index)),
    );
  });
  router.post(
    '/books',
    raw({
      type: ['application/pdf', 'application/epub+zip'],
      limit: c.pdfLimitBytes,
      inflate: false,
    }),
    async (req, res) => {
      const format = req.is('application/epub+zip') ? 'epub' : 'pdf';
      if (!Buffer.isBuffer(req.body)) throw new Problem('Choose a valid PDF or EPUB.');
      if (format === 'epub') {
        try {
          const archive = await openArchive(req.body);
          await archive.close();
        } catch {
          throw new Problem('Choose a valid, DRM-free EPUB.');
        }
      } else if (
        !req.body.subarray(0, 1024).includes('%PDF-') ||
        !req.body.subarray(-4096).includes('%%EOF')
      )
        throw new Problem('Choose a valid PDF file.');
      let input: unknown;
      try {
        input = JSON.parse(decodeURIComponent(req.get('X-Book-Settings') || ''));
      } catch {
        throw new Problem('Missing book settings.');
      }
      const { name, ...options } = c.bookSettings.parse(input);
      if (!manager.availability.some((p) => p.id === options.providerId))
        throw new Problem('Invalid provider.');
      const s = createSession({ ...options, question: name });
      s.book = { name, format };
      manager.validateModel(s);
      transaction(store.db, () => {
        store.save(s);
        store.db.prepare('INSERT INTO books VALUES (?,?)').run(s.id, req.body);
      });
      res.json(s);
    },
  );
  router.get('/books/:id', (req, res) => {
    const row = store.db.prepare('SELECT pdf FROM books WHERE sessionId=?').get(req.params.id);
    if (!row) throw new Problem('Book unavailable.', 404);
    res
      .type(
        store.get(req.params.id).book?.format === 'epub'
          ? 'application/epub+zip'
          : 'application/pdf',
      )
      .set('Content-Disposition', 'attachment')
      .send(Buffer.from(row.pdf as Uint8Array));
  });
  router.patch('/books/:id/position', (req, res) => {
    store.edit(req.params.id, (s) => {
      if (!s.book) throw new Problem('Book unavailable.', 404);
      if (s.book.format === 'epub') s.book.epubPosition = c.epubPosition.parse(req.body);
      else s.book.position = c.viewpoint.parse(req.body);
    });
    res.json({});
  });
  router.get('/sessions', (_, res) => res.json(store.list()));
  router.post('/sessions', (req, res) =>
    res.json(
      manager.submit(req.get('Idempotency-Key'), req.path, req.body, () => {
        const s = createSession(c.create.parse(req.body));
        manager.validateModel(s);
        return { s, nodeId: s.rootNodeId, kind: 'explain' };
      }),
    ),
  );
  router.post('/nodes/:id/children', (req, res) =>
    res.json(
      manager.submit(req.get('Idempotency-Key'), req.path, req.body, () => {
        const s = store.get(store.lookup(req.params.id));
        const data = c.child.parse(req.body);
        const fromBook = !!s.book && req.params.id === s.rootNodeId;
        if (fromBook !== !!(data.bookQuote || data.bookSearch))
          throw new Problem('Choose Ask the book or select a passage to start a book branch.');
        if (data.bookQuote && 'section' in data.bookQuote !== (s.book?.format === 'epub'))
          throw new Problem('The selected passage does not match this book.');
        const n = append(s, req.params.id, data.question);
        if (data.bookQuote) n.bookQuote = data.bookQuote;
        if (data.bookSearch) n.bookSearch = true;
        if (data.suggestionRevisionId) {
          const answer = s.revisions.find(
            (a) => a.nodeId === n.parentId && a.id === data.suggestionRevisionId,
          );
          if (!answer || !c.suggestionsFor(s, answer)?.includes(data.question))
            throw new Problem('Question does not belong to this answer.');
          if (
            s.nodes.some(
              (x) => x.suggestionRevisionId === answer.id && x.question === data.question,
            )
          )
            throw new Problem('This question already has a branch. Refresh to open it.', 409);
          n.suggestionRevisionId = answer.id;
        }
        if (data.anchor) {
          if (
            !s.revisions.some(
              (a) => a.nodeId === n.parentId && a.id === data.anchor!.answerRevisionId,
            )
          )
            throw new Problem('Anchor does not belong to the parent answer.');
          n.parentAnchor = data.anchor;
        }
        return { s, nodeId: n.id, kind: 'explain' };
      }),
    ),
  );
  router.post('/nodes/:id/runs', (req, res) =>
    res.json(
      manager.submit(req.get('Idempotency-Key'), req.path, req.body, () => {
        const s = store.get(store.lookup(req.params.id));
        if (s.book && req.params.id === s.rootNodeId)
          throw new Problem('Select a passage in the book first.');
        if (req.body.kind === 'suggest') {
          const { revisionId: target } = z
            .strictObject({ kind: z.literal('suggest'), revisionId: c.id })
            .parse(req.body);
          const answer = s.revisions.find((a) => a.nodeId === req.params.id && a.id === target);
          if (!answer || c.suggestionsFor(s, answer))
            throw new Problem('Check the selected answer.');
          return { s, nodeId: req.params.id, kind: 'suggest', suggestionTarget: target };
        }
        const { kind } = z
          .strictObject({ kind: z.enum(['regenerate', 'explain', 'synthesize']) })
          .parse(req.body);
        return { s, nodeId: req.params.id, kind };
      }),
    ),
  );
  router.get('/nodes/:id/revisions', (req, res) => {
    const s = store.get(store.lookup(req.params.id));
    res.json(s.revisions.filter((r) => r.nodeId === req.params.id));
  });
  router.get('/runs/:id', (req, res) => res.json(manager.run(req.params.id)));
  router.post('/runs/:id/cancel', (req, res) => res.json(manager.cancel(req.params.id)));
  router.get('/runs/:id/events', (req, res) => {
    const id = req.params.id;
    manager.run(id);
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
    let seq = Number(req.get('Last-Event-ID')) || 0;
    function send(markdown?: string) {
      try {
        const run = manager.run(id);
        res.write('id: ' + ++seq + '\ndata: ' + JSON.stringify({ run, markdown }) + '\n\n');
        if (!active(run)) res.end();
      } catch {
        res.end();
      }
    }
    manager.events.on(id, send);
    res.on('close', () => manager.events.off(id, send));
    send();
  });
  router.get('/sessions/:id', (req, res) => res.json(store.get(req.params.id)));
  router.patch('/sessions/:id', (req, res) =>
    res.json(
      store.edit(req.params.id, (s) => {
        const changes = c.settings.partial().parse(req.body);
        if (s.book && changes.workspaceId) throw new Problem('A book cannot use a workspace.');
        if ('workspaceId' in changes && changes.workspaceId !== s.workspaceId) {
          if (s.runs.some(active))
            throw new Problem(
              'Wait for active runs or cancel them before changing workspace.',
              409,
            );
          manager.spaces.get(changes.workspaceId);
        }
        const modelChanged = 'modelId' in changes && changes.modelId !== s.modelId;
        if (modelChanged && !('reasoningEffort' in changes)) changes.reasoningEffort = null;
        if (
          modelChanged ||
          ('reasoningEffort' in changes && changes.reasoningEffort !== (s.reasoningEffort ?? null))
        )
          manager.validateModel({ ...s, ...changes });
        Object.assign(s, changes);
      }),
    ),
  );
  router.post('/sessions/:id/select', (req, res) =>
    res.json(
      store.edit(req.params.id, (s) => {
        s.activeNodeId = live(s, c.id.parse(req.body.nodeId)).id;
      }),
    ),
  );
  router.delete('/sessions/:id', (req, res) => {
    z.literal(true).parse(req.body.confirm);
    const previous = store.get(req.params.id);
    store.db.prepare('DELETE FROM sessions WHERE id=?').run(req.params.id);
    manager.deleted(previous, true);
    res.json({});
  });
  router.patch('/nodes/:id/understanding', (req, res) => {
    const data = z.strictObject({ understanding: c.state, back: z.boolean() }).parse(req.body);
    res.json(
      store.edit(store.lookup(req.params.id), (s) => {
        const n = live(s, req.params.id);
        n.understanding = data.understanding;
        n.updatedAt = now();
        if (data.back && n.parentId) s.activeNodeId = n.parentId;
      }),
    );
  });
  router.delete('/nodes/:id', (req, res) => {
    const s = store.edit(store.lookup(req.params.id), (s) => remove(s, req.params.id));
    manager.deleted(s);
    res.json(s);
  });
  router.post('/deletions/:id/restore', (req, res) =>
    res.json(
      store.edit(store.lookup(req.params.id, 'nodes', 'deletionGroupId'), (s) =>
        restore(s, req.params.id),
      ),
    ),
  );
  return router;
}
