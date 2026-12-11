import type { Answer } from '../contracts/index.ts';
export interface GenerateRequest {
  runId: string;
  prompt: string;
  workspacePath: string | null;
  modelId: string | null;
  timeoutMs: number;
}
export type AgentEvent =
  | { type: 'started'; providerThreadId?: string }
  | { type: 'progress'; message: string }
  | { type: 'answer_snapshot'; markdown: string }
  | { type: 'completed'; answer: Answer; usage?: { inputTokens?: number; outputTokens?: number } }
  | { type: 'failed'; code: string; message: string }
  | { type: 'cancelled' };
export interface AgentProvider {
  readonly id: string;
  checkAvailability(): Promise<{ available: boolean; detail?: string }>;
  generate(request: GenerateRequest, signal: AbortSignal): AsyncIterable<AgentEvent>;
}
export class Mock implements AgentProvider {
  readonly id = 'mock';
  async checkAvailability() {
    return { available: true };
  }
  async *generate(_request: GenerateRequest, signal: AbortSignal): AsyncIterable<AgentEvent> {
    yield { type: 'started' };
    if (signal.aborted) yield { type: 'cancelled' };
    else
      yield {
        type: 'completed',
        answer: {
          markdown:
            'A **depth-first search** follows one branch as far as it can before returning to the last fork. Think of exploring a maze and leaving a bookmark at every junction.\n\n### How it works\n\n1. Visit the current node.\n2. Explore each child in order.\n3. Return to the parent when the branch ends.\n\n```js\nfunction explore(node) {\n  visit(node);\n  for (const child of node.children) explore(child);\n}\n```\n\nFor a tree with $n$ nodes, the traversal takes $O(n)$ time.',
          sources: [],
        },
      };
  }
}
