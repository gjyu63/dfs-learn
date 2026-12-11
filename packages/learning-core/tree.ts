import type { Question, Session, Run, Revision } from '../contracts/index.ts';
export class Problem extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}
export const now = () => new Date().toISOString();
export const uuid = () => crypto.randomUUID();
export function required<T>(value: T | undefined): T {
  if (!value) throw new Problem('This item is no longer available.', 404);
  return value;
}
export function live(s: Session, id: string) {
  return required(s.nodes.find((n) => n.id === id && !n.deletedAt));
}
export function createSession(
  input: Pick<Session, 'providerId'> &
    Partial<Pick<Session, 'title' | 'workspaceId' | 'modelId' | 'reasoningEffort' | 'language'>> & {
      question: string;
    },
): Session {
  const s: Session = {
    id: uuid(),
    title: input.title || input.question.slice(0, 100).trim(),
    workspaceId: input.workspaceId ?? null,
    modelId: input.modelId ?? null,
    reasoningEffort: input.reasoningEffort ?? null,
    language: input.language ?? null,
    providerId: input.providerId,
    rootNodeId: uuid(),
    activeNodeId: '',
    nodes: [],
    runs: [],
    revisions: [],
    createdAt: now(),
    updatedAt: now(),
  };
  append(s, null, input.question);
  return s;
}
export function append(s: Session, parentId: string | null, question: string) {
  if (parentId) live(s, parentId);
  else if (s.nodes.length) throw new Problem('Session already has a root');
  const n: Question = {
    id: parentId ? uuid() : s.rootNodeId,
    sessionId: s.id,
    parentId,
    question,
    position: s.nodes.filter((x) => x.parentId === parentId).length,
    understanding: 'unresolved',
    deletedAt: null,
    deletionGroupId: null,
    currentAnswerRevisionId: null,
    createdAt: now(),
    updatedAt: now(),
  };
  s.nodes.push(n);
  s.activeNodeId = n.id;
  return n;
}
export const active = (r: Run) => r.state === 'queued' || r.state === 'running';
export function enqueue(s: Session, nodeId: string, kind: Run['kind'] = 'explain') {
  live(s, nodeId);
  if (s.runs.some((r) => r.nodeId === nodeId && active(r)))
    throw new Problem('Already generating an answer.', 409);
  const run: Run = {
    id: uuid(),
    nodeId,
    sessionId: s.id,
    kind,
    providerId: s.providerId,
    modelId: s.modelId,
    reasoningEffort: s.reasoningEffort ?? null,
    workspaceId: s.workspaceId ?? null,
    state: 'queued',
    message: 'Queued',
    startedAt: null,
    finishedAt: null,
    errorCode: null,
  };
  s.runs.push(run);
  return run;
}
export function finish(
  s: Session,
  run: Run,
  answer: Pick<Revision, 'markdown' | 'sources' | 'suggestions'>,
) {
  if (run.state !== 'running') return;
  const n = live(s, run.nodeId);
  const rev = {
    workspaceId: run.workspaceId ?? null,
    id: uuid(),
    nodeId: n.id,
    runId: run.id,
    createdAt: now(),
    ...answer,
  };
  s.revisions.push(rev);
  n.currentAnswerRevisionId = rev.id;
  n.updatedAt = now();
  Object.assign(run, { state: 'completed', message: 'Completed', finishedAt: now() });
}
export function remove(s: Session, id: string) {
  const parent = live(s, id).parentId;
  if (!parent) throw new Problem('Delete the whole session to remove its root.');
  const group = uuid(),
    deleted = new Set([id]),
    time = now();
  // Parents always precede their children in append order.
  for (const n of s.nodes) {
    if (n.deletedAt || (!deleted.has(n.id) && !deleted.has(n.parentId!))) continue;
    deleted.add(n.id);
    Object.assign(n, { deletedAt: time, deletionGroupId: group, updatedAt: time });
  }
  if (deleted.has(s.activeNodeId)) s.activeNodeId = parent;
  for (const r of s.runs)
    if (deleted.has(r.nodeId) && active(r))
      Object.assign(r, { state: 'cancelled', message: 'Cancelled', finishedAt: time });
  return group;
}
export function restore(s: Session, group: string) {
  const nodes = s.nodes.filter((n) => n.deletionGroupId === group);
  const first = required(nodes[0]);
  if (!s.nodes.some((n) => n.id === first.parentId && !n.deletedAt))
    throw new Problem('Restore the parent branch first.', 409);
  for (const n of nodes)
    Object.assign(n, { deletedAt: null, deletionGroupId: null, updatedAt: now() });
  s.activeNodeId = first.id;
}
