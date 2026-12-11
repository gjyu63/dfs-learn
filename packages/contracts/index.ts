import { z } from 'zod';
export const source = z.strictObject({
  relativePath: z.string().min(1).max(1024),
  startLine: z.int().positive(),
  endLine: z.int().positive(),
});
export const answer = z.strictObject({
  markdown: z.string().trim().min(1).max(200000),
  sources: z.array(source).max(32),
});
export type Answer = z.infer<typeof answer>;
export const providers = z.array(
  z.object({ id: z.string(), available: z.boolean(), detail: z.string().optional() }),
);
