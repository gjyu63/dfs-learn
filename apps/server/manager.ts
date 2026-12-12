import { readyBook } from './book-index.ts';
import { openBookTools } from '../../packages/agent-providers/book-tools.ts';
import type { Workspaces } from './workspaces.ts';
import { EventEmitter } from 'node:events';
import { build } from '../../packages/context-builder/index.ts';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import * as c from '../../packages/contracts/index.ts';
import {
  active,
  enqueue,
  finish,
  live,
  now,
  Problem,
  required,
} from '../../packages/learning-core/tree.ts';
import { transaction } from '../../packages/learning-core/db.ts';
import type {
  AgentEvent,
  AgentProvider,
  GenerateRequest,
} from '../../packages/agent-providers/index.ts';
import type { Store } from './store.ts';
const timeoutMs = z.coerce
  .number()
  .int()
  .min(100)
  .max(3600000)
  .parse(process.env.DFS_TIMEOUT_MS || 180000);
const maxRuns = z.coerce
  .number()
  .int()
  .nonnegative()
  .parse(process.env.DFS_LEARN_MAX_LIVE_RUNS ?? Number.MAX_SAFE_INTEGER);
export class Manager {
  events = new EventEmitter();
  controllers = new Map<string, AbortController>();
  tail = Promise.resolve();
  count = 0;
  constructor(
    readonly store: Store,
    readonly providers: AgentProvider[],
    readonly spaces: Workspaces,
  ) {}
  availability: z.infer<typeof c.providers> = [];
  async checkProviders() {
    this.availability = await Promise.all(
      this.providers.map(async (provider) => {
        const status = await provider.checkAvailability();
        const models =
          status.available && provider.listModels
            ? await provider.listModels().catch(() => [])
            : [];
        return { id: provider.id, ...status, models };
      }),
    );
    return this.availability;
  }
  validateModel({
    providerId,
    modelId,
    reasoningEffort,
  }: Pick<c.Session, 'providerId' | 'modelId' | 'reasoningEffort'>) {
    const models = this.availability.find((p) => p.id === providerId)?.models ?? [];
    const model = models.find((m) => m.id === (modelId ?? ''));
    if (modelId && models.length && !model)
      throw new Problem('Choose a model offered by this provider.');
    if (reasoningEffort && !model?.efforts.includes(reasoningEffort))
      throw new Problem('Choose a reasoning effort supported by this model.');
  }
  submit(
    key: string | undefined,
    path: string,
    input: unknown,
    prepare: () => { s: c.Session; nodeId: string; kind: c.Run['kind']; suggestionTarget?: string },
  ) {
    const id = c.id.parse(key);
    const digest = createHash('sha256')
      .update(JSON.stringify([path, input]))
      .digest('hex');
    return transaction(this.store.db, () => {
      const row = this.store.db.prepare('SELECT digest,result FROM requests WHERE id=?').get(id);
      if (row) {
        if (row.digest !== digest)
          throw new Problem('Request ID already used with different data.', 409);
        return JSON.parse(String(row.result));
      }
      const { s, nodeId, kind, suggestionTarget } = prepare();
      const provider = this.providers.find((p) => p.id === s.providerId);
      const status = this.availability.find((p) => p.id === s.providerId);
      if (!provider || !status?.available)
        throw new Problem(status?.detail || 'This session’s provider is unavailable.', 409);
      const run = enqueue(s, nodeId, kind);
      if (kind === 'suggest') {
        run.suggestionTarget = suggestionTarget;
        run.workspaceId = null;
      }
      const workspacePath = this.spaces.get(run.workspaceId);
      const instructions = workspacePath
        ? provider.workspaceInstructions?.(workspacePath)
        : undefined;
      const { prompt, manifest, bookPages } = build(s, run, undefined, instructions, () =>
        readyBook(this.store.db, s.id),
      );
      run.contextManifest = manifest;
      const result = { sessionId: s.id, nodeId, runId: run.id };
      this.store.save(s);
      this.store.db
        .prepare('INSERT INTO requests VALUES(?,?,?)')
        .run(id, digest, JSON.stringify(result));
      const req = {
        runId: run.id,
        bookPages,
        prompt,
        modelId: run.modelId,
        reasoningEffort: run.reasoningEffort,
        workspacePath,
        suggestionsOnly: kind === 'suggest',
        timeoutMs,
      };
      const controller = new AbortController();
      this.controllers.set(run.id, controller);
      this.tail = this.tail
        .then(() => this.execute(provider, s.id, req, controller))
        .catch(() => {
          console.error('Generation could not be recorded.');
        })
        .finally(() => {
          this.controllers.delete(run.id);
        });
      return result;
    });
  }
  run(id: string) {
    const s = this.store.get(this.store.lookup(id, 'runs'));
    return required(s.runs.find((r) => r.id === id));
  }
  update(sid: string, id: string, edit: (r: c.Run, s: c.Session) => void) {
    const result = this.store.edit(sid, (s) => {
      const r = required(s.runs.find((x) => x.id === id));
      if (active(r)) edit(r, s);
    });
    this.events.emit(id);
    return result;
  }
  cancel(id: string) {
    const run = this.run(id);
    const s = this.update(run.sessionId, id, (r) =>
      Object.assign(r, { state: 'cancelled', message: 'Cancelled', finishedAt: now() }),
    );
    this.controllers.get(id)?.abort();
    return s;
  }
  deleted(s: c.Session, all = false) {
    for (const r of s.runs)
      if (all || r.state === 'cancelled') {
        this.controllers.get(r.id)?.abort();
        this.events.emit(r.id);
      }
  }
  async execute(
    provider: AgentProvider,
    sid: string,
    req: GenerateRequest,
    controller: AbortController,
  ) {
    const id = req.runId,
      signal = controller.signal;
    if (signal.aborted || !active(this.run(id))) return;
    const change = (fn: (r: c.Run, s: c.Session) => void) => this.update(sid, id, fn);
    const fail = (code: string, message: string) =>
      change((r) =>
        Object.assign(r, { state: 'failed', errorCode: code, message, finishedAt: now() }),
      );
    if (req.workspacePath) {
      try {
        if (this.spaces.validate(req.workspacePath) !== req.workspacePath) throw Error();
      } catch {
        fail('workspace', 'Workspace is no longer available. Review session settings.');
        return;
      }
    }
    if (provider.id !== 'mock' && ++this.count > maxRuns) {
      fail('limit', 'Configured generation limit reached.');
      return;
    }
    change((r) =>
      Object.assign(r, { state: 'running', startedAt: now(), message: 'Starting provider' }),
    );
    let book: Awaited<ReturnType<typeof openBookTools>> | undefined;
    let expired = false;
    const timer = setTimeout(() => {
      expired = true;
      controller.abort();
    }, timeoutMs);
    try {
      if (req.bookPages) {
        book = await openBookTools(this.store.db, sid, req.bookPages, signal, (message) => {
          change((r) => {
            r.message = message;
          });
        });
        req.bookUrl = book.url;
        if (signal.aborted) {
          if (expired) fail('timeout', 'Generation timed out.');
          return;
        }
      }
      let terminal: AgentEvent | undefined;
      for await (const event of provider.generate(req, signal)) {
        if (signal.aborted) continue;
        if (terminal) throw Error('Unexpected event after completion');
        if (event.type === 'started')
          change((r) => {
            if (event.providerThreadId) r.providerThreadId = event.providerThreadId;
            if (event.process) r.process = { ...event.process, startedAt: now() };
          });
        else if (event.type === 'progress') change((r) => (r.message = event.message));
        else if (event.type === 'answer_snapshot')
          this.events.emit(id, event.markdown.slice(0, 200000));
        else terminal = event;
      }
      if (expired) fail('timeout', 'Generation timed out.');
      else if (signal.aborted) return;
      else if (terminal?.type === 'suggested' && req.suggestionsOnly) {
        const { suggestions, usage } = terminal;
        change((r) =>
          Object.assign(r, {
            suggestions: c.suggestions.parse(suggestions),
            usage,
            state: 'completed',
            message: 'Completed',
            finishedAt: now(),
          }),
        );
      } else if (terminal?.type === 'completed' && !req.suggestionsOnly) {
        if (book && !book.activity.searches.length && !book.activity.reads.length) {
          fail(
            'book',
            'The provider did not consult the book. Check that it supports local MCP tools and retry.',
          );
          return;
        }
        const result = c.answer.parse(terminal.answer),
          usage = terminal.usage;
        change((r, s) => {
          r.usage = usage;
          if (book) r.bookActivity = book.activity;
          finish(s, r, {
            markdown: result.markdown,
            suggestions: result.suggestions,
            sources: result.sources.map((ref) => this.spaces.verify(r.workspaceId, ref)),
          });
        });
      } else if (terminal?.type === 'failed') fail(terminal.code, terminal.message);
      else if (terminal?.type === 'cancelled') this.cancel(id);
      else fail('missing', 'Provider ended without an answer.');
    } catch {
      if (!signal.aborted || expired)
        fail(
          expired ? 'timeout' : 'invalid',
          expired ? 'Generation timed out.' : 'Unable to generate a valid answer.',
        );
    } finally {
      book?.close();
      clearTimeout(timer);
      try {
        this.store.edit(sid, (s) => {
          const r = s.runs.find((x) => x.id === id);
          if (r?.process) r.process.finishedAt = now();
        });
      } catch {
        /* Session deleted while draining the process. */
      }
    }
  }
}
