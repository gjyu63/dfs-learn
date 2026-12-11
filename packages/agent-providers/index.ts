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
    else yield { type: 'completed', answer: { markdown: 'Mock explanation', sources: [] } };
  }
}
