import { Router, type ErrorRequestHandler } from 'express';
import { z } from 'zod';
import * as c from '../../packages/contracts/index.ts';
import {
  append,
  createSession,
  enqueue,
  finish,
  live,
  Problem,
  remove,
  restore,
  now,
} from '../../packages/learning-core/tree.ts';
import type { AgentProvider } from '../../packages/agent-providers/index.ts';
import { Store } from './store.ts';
export const errors: ErrorRequestHandler = (e, _req, res, _next) => {
  if (e instanceof Problem) res.status(e.status).json({ error: e.message });
  else if (e instanceof z.ZodError || e.status === 400 || e.status === 413)
    res.status(400).json({ error: 'Invalid input. Check field lengths and format.' });
  else res.status(500).json({ error: 'Unable to complete this operation.' });
};
export function api(store: Store, provider: AgentProvider) {
  const router = Router();
  async function explain(s: c.Session) {
    const run = enqueue(s, s.activeNodeId);
    run.state = 'running';
    run.startedAt = now();
    for await (const event of provider.generate(
      {
        runId: run.id,
        prompt: live(s, run.nodeId).question,
        modelId: s.modelId,
        workspacePath: null,
        timeoutMs: 180000,
      },
      new AbortController().signal,
    )) {
      if (event.type === 'completed') finish(s, run, c.answer.parse(event.answer));
    }
    return store.save(s);
  }
  router.get('/sessions', (_, res) => res.json(store.list()));
  router.post('/sessions', async (req, res) => {
    const input = c.create.parse(req.body);
    if (input.providerId !== provider.id) throw new Problem('Invalid provider');
    res.json(await explain(createSession(input)));
  });
  router.get('/sessions/:id', (req, res) => res.json(store.get(req.params.id)));
  router.patch('/sessions/:id', (req, res) =>
    res.json(
      store.edit(req.params.id, (s) => Object.assign(s, c.settings.partial().parse(req.body))),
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
    store.db.prepare('DELETE FROM sessions WHERE id=?').run(req.params.id);
    res.json({});
  });
  router.post('/nodes/:id/children', async (req, res) => {
    const s = store.get(store.lookup(req.params.id));
    append(s, req.params.id, c.child.parse(req.body).question);
    res.json(await explain(s));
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
  router.delete('/nodes/:id', (req, res) =>
    res.json(store.edit(store.lookup(req.params.id), (s) => remove(s, req.params.id))),
  );
  router.post('/deletions/:id/restore', (req, res) =>
    res.json(
      store.edit(store.lookup(req.params.id, 'nodes', 'deletionGroupId'), (s) =>
        restore(s, req.params.id),
      ),
    ),
  );
  return router;
}
