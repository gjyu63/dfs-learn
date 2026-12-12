import type { Answer, ModelChoice, ReasoningEffort } from '../contracts/index.ts';
export interface GenerateRequest {
  runId: string;
  prompt: string;
  workspacePath: string | null;
  modelId: string | null;
  reasoningEffort?: ReasoningEffort | null;
  timeoutMs: number;
  suggestionsOnly?: boolean;
  bookUrl?: string;
  bookPages?: number;
}
export type AgentEvent =
  | {
      type: 'started';
      providerThreadId?: string;
      process?: { pid: number; executable: string; version: string };
    }
  | { type: 'progress'; message: string }
  | { type: 'answer_snapshot'; markdown: string }
  | { type: 'completed'; answer: Answer; usage?: { inputTokens?: number; outputTokens?: number } }
  | {
      type: 'suggested';
      suggestions: string[];
      usage?: { inputTokens: number; outputTokens: number };
    }
  | { type: 'failed'; code: string; message: string }
  | { type: 'cancelled' };
export interface AgentProvider {
  readonly id: string;
  listModels?(): Promise<ModelChoice[]>;
  workspaceInstructions?(path: string): string;
  checkAvailability(): Promise<{ available: boolean; detail?: string }>;
  generate(request: GenerateRequest, signal: AbortSignal): AsyncIterable<AgentEvent>;
}
export class Mock implements AgentProvider {
  readonly id = 'mock';
  count = 0;
  constructor(private readonly script: string[] = []) {}

  async checkAvailability() {
    return { available: true };
  }
  async *generate(_request: GenerateRequest, signal: AbortSignal): AsyncIterable<AgentEvent> {
    yield { type: 'started' };
    const step = this.script[this.count++] || 'ok';
    yield { type: 'progress', message: 'Preparing sample answer' };
    if (step === 'slow')
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 5000);
        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            resolve(null);
          },
          { once: true },
        );
      });
    if (step === 'error') {
      yield { type: 'failed', code: 'mock', message: 'Sample failure' };
      return;
    }
    let sample = '';
    if (_request.bookUrl && step !== 'skip-tools' && !signal.aborted) {
      const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
      const { StreamableHTTPClientTransport } =
        await import('@modelcontextprotocol/sdk/client/streamableHttp.js');
      const client = new Client({ name: 'dfs-mock', version: '1' });
      try {
        await client.connect(new StreamableHTTPClientTransport(new URL(_request.bookUrl)));
        const page = _request.bookPages!;
        await client.callTool({ name: 'read_page', arguments: { page } });
        sample = 'Sample answer from [p. ' + page + '](#page-' + page + ').';
      } finally {
        await client.close();
      }
    }
    const suggestions =
      this.count % 2
        ? [
            'How does DFS remember where to return?',
            'Can we trace a search through a small maze?',
            'What happens if the graph has a cycle?',
          ]
        : [
            'How could I replace recursion with a stack?',
            'When should I mark a node as visited?',
            'How much memory does a deep tree need?',
          ];
    if (signal.aborted) yield { type: 'cancelled' };
    else if (_request.suggestionsOnly) yield { type: 'suggested', suggestions };
    else
      yield {
        type: 'completed',
        answer: {
          suggestions,
          markdown: sample
            ? sample
            : step === 'html'
              ? '<script>alert(1)</script>\n\n![no](https://invalid.test/image) [link](javascript:alert(1))'
              : 'A **depth-first search** follows one branch as far as it can before returning to the last fork. Think of exploring a maze and leaving a bookmark at every junction.\n\n### How it works\n\n1. Visit the current node.\n2. Explore each child in order.\n3. Return to the parent when the branch ends.\n\n```js\nfunction explore(node) {\n  visit(node);\n  for (const child of node.children) explore(child);\n}\n```\n\nFor a tree with $n$ nodes, the traversal takes $O(n)$ time.',
          sources: _request.workspacePath
            ? ['./src/policy.ts', '../outside', 'src/link.ts', 'src/service.ts', './'].map(
                (relativePath, i) => ({
                  relativePath,
                  startLine: 1,
                  endLine: i === 3 ? 100000 : 2,
                }),
              )
            : [],
        },
      };
  }
}
