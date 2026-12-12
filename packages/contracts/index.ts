import { z } from 'zod';
export const source = z.strictObject({
  relativePath: z.string().min(1).max(1024),
  startLine: z.int().positive(),
  endLine: z.int().positive(),
});
export const suggestions = z
  .array(
    z
      .string()
      .trim()
      .min(1)
      .max(180)
      .regex(/^[^\r\n]+$/),
  )
  .length(3)
  .refine((items) => new Set(items.map((q) => q.toLowerCase())).size === 3);
export const answer = z.strictObject({
  suggestions,
  markdown: z.string().trim().min(1).max(200000),
  sources: z.array(source).max(32),
});
export type Answer = z.infer<typeof answer>;
export const modelId = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/);
export const reasoningEffort = z.enum([
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
  'ultra',
  'persistent',
]);
export type ReasoningEffort = z.infer<typeof reasoningEffort>;
export const modelChoice = z.object({
  id: modelId.or(z.literal('')),
  label: z.string().trim().min(1).max(100),
  efforts: z.array(reasoningEffort),
  defaultEffort: reasoningEffort.optional(),
});
export type ModelChoice = z.infer<typeof modelChoice>;
export const providers = z.array(
  z.object({
    id: z.string(),
    available: z.boolean(),
    detail: z.string().optional(),
    models: z.array(modelChoice).default([]),
  }),
);
export const id = z.uuid();
export const question = z.string().trim().min(1).max(5000);
export const state = z.enum(['unresolved', 'resolved', 'blackbox']);
export const settings = z.strictObject({
  workspaceId: id.nullish(),
  title: z.string().trim().min(1).max(150),
  modelId: modelId.nullable(),
  reasoningEffort: reasoningEffort.nullish(),
  language: z.string().trim().min(1).max(80).nullable(),
});
export const create = settings
  .partial()
  .extend({ question, providerId: z.enum(['codex', 'claude', 'agency', 'mock']).default('codex') });
const anchor = z.strictObject({
  answerRevisionId: id,
  selectedText: z.string().min(1).max(2000),
  startOffset: z.int().nonnegative().nullable(),
  endOffset: z.int().nonnegative().nullable(),
});
const point = z.strictObject({ x: z.number(), y: z.number() });
const quad = z.strictObject({
  upperLeft: point,
  upperRight: point,
  lowerLeft: point,
  lowerRight: point,
});
const pdfQuote = z
  .strictObject({
    text: z.string().trim().min(1).max(4000),
    pages: z
      .array(
        z.strictObject({
          index: z.int().nonnegative(),
          quads: z.array(quad).min(1).max(160),
        }),
      )
      .min(1)
      .max(12),
  })
  .refine(
    ({ pages }) =>
      pages.every((p, i) => !i || pages[i - 1].index < p.index) &&
      pages.reduce((sum, p) => sum + p.quads.length, 0) <= 160,
  );
export const epubLocation = z.strictObject({
  section: z.int().nonnegative(),
  offset: z.int().nonnegative(),
  title: z.string().trim().min(1).max(240),
});
export type EpubLocation = z.infer<typeof epubLocation>;
export const epubQuote = epubLocation
  .extend({
    end: z.int().positive(),
    text: z.string().trim().min(1).max(4000),
  })
  .refine((q) => q.end > q.offset);
export type EpubQuote = z.infer<typeof epubQuote>;
export const bookQuote = z.union([pdfQuote, epubQuote]);
export type BookQuote = z.infer<typeof bookQuote>;
export const bookLimits = {
  searches: 5,
  reads: 6,
  results: 4,
  snippet: 200,
  excerpt: 3000,
  pages: 10000,
  pageChars: 64000,
};
export const bookActivity = z.object({
  locations: z.record(z.string(), epubLocation).optional(),
  searches: z.array(z.string()),
  reads: z.array(z.number()),
  pages: z.array(z.number()),
});
export type BookActivity = z.infer<typeof bookActivity>;
export const child = z
  .strictObject({
    question,
    anchor: anchor.optional(),
    suggestionRevisionId: id.optional(),
    bookQuote: bookQuote.optional(),
    bookSearch: z.literal(true).optional(),
  })
  .refine(
    (data) =>
      [data.anchor, data.suggestionRevisionId, data.bookQuote, data.bookSearch].filter(Boolean)
        .length <= 1,
  );
const ref = z.object({ id, revisionId: id.nullable(), understanding: state });
const manifest = z.object({
  version: z.string(),
  rootId: id,
  ancestors: z.array(ref),
  children: z.array(ref),
  priorRevisionId: id.nullable(),
  anchor: anchor.nullable(),
  bookQuoteNodeId: id.optional(),
  bookSearchNodeId: id.optional(),
  language: z.string().nullable(),
  workspaceId: id.nullable(),
  truncated: z.array(id),
});
const timestamps = { createdAt: z.string(), updatedAt: z.string() };
const node = z.object({
  id,
  sessionId: id,
  parentId: id.nullable(),
  parentAnchor: anchor.nullish(),
  bookSearch: z.literal(true).optional(),
  bookQuote: bookQuote.optional(),
  suggestionRevisionId: id.optional(),
  position: z.int(),
  question,
  understanding: state,
  currentAnswerRevisionId: id.nullable(),
  deletedAt: z.string().nullable(),
  deletionGroupId: id.nullable(),
  ...timestamps,
});
export const revision = answer.extend({
  suggestions: suggestions.optional(), // Answers saved before suggestions were introduced.
  workspaceId: id.nullish(),
  sources: z.array(
    source.extend({
      status: z.enum(['verified', 'stale', 'unverified']).optional(),
      contentHash: z.string().nullish(),
    }),
  ),
  id,
  nodeId: id,
  runId: id,
  createdAt: z.string(),
});
export const run = z.object({
  id,
  nodeId: id,
  sessionId: id,
  providerId: z.string(),
  modelId: z.string().nullable(),
  reasoningEffort: reasoningEffort.nullish(),
  workspaceId: id.nullish(),
  contextManifest: manifest.optional(),
  bookActivity: bookActivity.optional(),
  kind: z.enum(['explain', 'regenerate', 'synthesize', 'suggest']),
  suggestionTarget: id.optional(),
  suggestions: suggestions.optional(),
  state: z.enum(['queued', 'running', 'completed', 'cancelled', 'failed', 'interrupted']),
  message: z.string(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  process: z
    .object({
      pid: z.number(),
      executable: z.string(),
      version: z.string(),
      startedAt: z.string(),
      finishedAt: z.string().optional(),
    })
    .optional(),
  providerThreadId: z.string().optional(),
  usage: z
    .object({ inputTokens: z.number().optional(), outputTokens: z.number().optional() })
    .optional(),
  errorCode: z.string().nullable(),
});
export const pdfLimitMB = 500;
export const pdfLimitBytes = pdfLimitMB * 1024 * 1024;
export const bookSettings = create.omit({ question: true, workspaceId: true, title: true }).extend({
  name: z.string().trim().min(1).max(255),
});
export const viewpoint = z.strictObject({
  anchor: z.strictObject({
    pageIndex: z.int().nonnegative(),
    fractionX: z.number(),
    fractionY: z.number(),
  }),
  zoom: z.union([
    z.strictObject({ level: z.number().positive().max(64) }),
    z.strictObject({ mode: z.enum(['automatic', 'fit-width', 'fit-page', 'fit-all']) }),
    z.strictObject({ pageWidth: z.number().positive() }),
    z.strictObject({ pageHeight: z.number().positive() }),
  ]),
});
export const epubPosition = z.strictObject({
  section: z.int().nonnegative(),
  offset: z.int().nonnegative(),
  size: z.int().min(14).max(32),
  spacing: z.number().min(1.2).max(2.4),
  theme: z.enum(['paper', 'sepia', 'night']),
});
export type EpubPosition = z.infer<typeof epubPosition>;
export const session = settings.extend({
  book: z
    .object({
      name: z.string(),
      format: z.enum(['pdf', 'epub']).optional(),
      epubPosition: epubPosition.optional(),
      position: viewpoint.optional(),
    })
    .optional(),
  id,
  rootNodeId: id,
  activeNodeId: id,
  providerId: z.string(),
  nodes: z.array(node),
  runs: z.array(run),
  revisions: z.array(revision),
  ...timestamps,
});
export type Session = z.infer<typeof session>;
export type Question = z.infer<typeof node>;
export type Run = z.infer<typeof run>;
export type Revision = z.infer<typeof revision>;

// Legacy answers stay immutable. An explicit suggestions-only run owns their questions.
export function suggestionsFor(s: Session, revision: Revision) {
  return (
    revision.suggestions ??
    s.runs.find((r) => r.suggestionTarget === revision.id && r.state === 'completed')?.suggestions
  );
}
