import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { z } from 'zod';
import { modelChoice, reasoningEffort, type ModelChoice } from '../contracts/index.ts';
import { cliEnv } from './cli-process.ts';

// Catalog responses can contain account details and system prompts. Only
// forward the fields used by the selectors, never raw CLI output.
async function query(file: string, provider: 'codex' | 'claude', args: string[], input?: string) {
  const command = promisify(execFile)(file, args, {
    cwd: tmpdir(),
    env: cliEnv(provider),
    timeout: 4500,
    killSignal: 'SIGKILL',
    windowsHide: true,
    maxBuffer: 4_000_000,
  });
  command.child.stdin?.on('error', () => {}).end(input);
  return (await command).stdout;
}

function levels(values: unknown[]) {
  return reasoningEffort.options.filter((level) => values.includes(level));
}

function unique(choices: unknown[]) {
  const models: ModelChoice[] = [];
  for (const choice of choices) {
    const parsed = modelChoice.safeParse(choice);
    if (parsed.success && !models.some((model) => model.id === parsed.data.id))
      models.push(parsed.data);
  }
  return models;
}

const codexEntry = z.object({
  visibility: z.literal('list'),
  slug: z.string(),
  display_name: z.string(),
  supported_reasoning_levels: z.array(z.object({ effort: z.string() })).default([]),
  default_reasoning_level: z.string().nullish(),
});
export async function codexModels(file: string) {
  for (const options of [[], ['--bundled']]) {
    try {
      const result = await query(file, 'codex', ['debug', 'models', ...options]);
      const entries = z.array(z.unknown()).parse(JSON.parse(result).models);
      const models = unique(
        entries.map((entry) => {
          const parsed = codexEntry.safeParse(entry);
          if (!parsed.success) return;
          const m = parsed.data;
          const efforts = levels(m.supported_reasoning_levels.map((x) => x.effort));
          return {
            id: m.slug,
            label: m.display_name,
            efforts,
            defaultEffort: efforts.find((level) => level === m.default_reasoning_level),
          };
        }),
      );
      if (models.length) {
        // The CLI chooses its default model. Only offer levels common to all candidates.
        const efforts = models[0].efforts.filter((e) => models.every((m) => m.efforts.includes(e)));
        return [{ id: '', label: 'Default model', efforts }, ...models];
      }
    } catch {
      // An offline refresh can still use the catalog shipped with Codex.
    }
  }
  return [];
}

const claudeEntry = z.object({
  value: z.string(),
  displayName: z.string(),
  supportsEffort: z.boolean().optional(),
  supportedEffortLevels: z.array(z.string()).optional(),
});
export async function claudeModels(file: string, protections: string[]) {
  // Initialize the CLI control protocol without sending a user turn.
  const request = {
    type: 'control_request',
    request_id: 'models',
    request: { subtype: 'initialize' },
  };
  const result = await query(
    file,
    'claude',
    [
      '--print',
      ...protections,
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--verbose',
      '--tools',
      '',
      '--settings',
      JSON.stringify({ disableAllHooks: true, autoMemoryEnabled: false }),
    ],
    JSON.stringify(request) + '\n',
  );
  for (const line of result.split('\n')) {
    if (!line.trim()) continue;
    const { type, response } = JSON.parse(line);
    if (
      type !== 'control_response' ||
      response?.request_id !== request.request_id ||
      response.subtype !== 'success'
    )
      continue;
    const entries = z.array(z.unknown()).parse(response.response.models);
    const models = unique(
      entries.map((entry) => {
        const parsed = claudeEntry.safeParse(entry);
        if (!parsed.success) return;
        const m = parsed.data;
        return {
          id: m.value === 'default' ? '' : m.value,
          label: m.value === 'default' ? 'Default model' : m.displayName,
          efforts: m.supportsEffort === false ? [] : levels(m.supportedEffortLevels ?? []),
        };
      }),
    );
    if (models.length && !models.some((m) => m.id === ''))
      models.unshift({ id: '', label: 'Default model', efforts: [] });
    return models;
  }
  return [];
}
