#!/usr/bin/env node
import { writeFileSync, readdirSync, readFileSync } from 'node:fs';
const args = process.argv.slice(2);
if (args.includes('--version')) {
  console.log('codex-cli 0.157.0');
  process.exit();
}
if (args.includes('--help')) {
  console.log(
    '--json --ephemeral --sandbox --skip-git-repo-check --ignore-user-config --ignore-rules --disable --output-schema --output-last-message',
  );
  process.exit();
}
if (args[0] === 'login') process.exit();
if (args[0] === 'debug' && args[1] === 'models') {
  const model = (slug, display_name, levels, visibility = 'list') => ({
    slug,
    display_name,
    visibility,
    default_reasoning_level: 'low',
    supported_reasoning_levels: levels.map((effort) => ({ effort })),
    instructions: 'PRIVATE',
  });
  console.log(
    JSON.stringify({
      models: [
        model('codex-model', 'Codex Model', ['low', 'medium', 'high', 'xhigh', 'ultra']),
        model('codex-small', 'Codex Small', ['low', 'medium']),
        model('hidden-model', 'Hidden', ['low'], 'hide'),
      ],
    }),
  );
  process.exit();
}
if (
  ![
    '--sandbox read-only',
    '--ask-for-approval never',
    '--ignore-user-config',
    '--disable hooks',
    '--disable plugins',
    'web_search="disabled"',
  ].every((flag) => args.join(' ').includes(flag)) ||
  readdirSync('.').length
)
  process.exit(2);
let prompt = '';
for await (const chunk of process.stdin) prompt += chunk;
const mode = prompt.trim().split(' ').at(-1);
if (mode === 'hang') {
  process.on('SIGTERM', () => {});
  setInterval(() => {}, 1000);
} else {
  const data = Buffer.from(
    '{"type":"thread.started","thread_id":"fake"}\n{"type":"unknown","v":"é"}\n{"type":"item.completed","item":{"type":"reasoning","text":"PRIVATE"}}\n',
  );
  const cut = data.indexOf('é') + 1;
  process.stdout.write(data.subarray(0, cut));
  await new Promise((r) => setTimeout(r, 10));
  process.stdout.write(data.subarray(cut));
  if (mode === 'malformed') console.log('{bad');
  if (mode === 'failure') console.log('{"type":"turn.failed","error":{"message":"quota"}}');
  const schema = JSON.parse(readFileSync(args[args.indexOf('--output-schema') + 1], 'utf8'));
  if (!schema.required.includes('suggestions')) process.exit(2);
  const suggestions = [
    'What is the first step?',
    'Why does the order matter?',
    'Can I see an example?',
  ];
  if (mode === 'duplicate') suggestions[2] = suggestions[0];
  if (mode === 'short') suggestions.pop();
  const selected = args.includes('--model') ? ' ' + args[args.indexOf('--model') + 1] : '';
  const effort = args.find((a) => a.startsWith('model_reasoning_effort='));
  const setting = effort ? ' ' + JSON.parse(effort.split('=')[1]) : '';
  const url = args.find((a) => a.startsWith('mcp_servers={dfs_book='))?.match(/url="([^"]+)"/)?.[1];
  if (url && (!args.includes('shell_tool') || !args.includes('unified_exec'))) process.exit(3);
  const book = url && (await (await import('./book-tools.mjs')).consult(url, prompt));
  if (mode !== 'missing')
    writeFileSync(
      args[args.indexOf('--output-last-message') + 1],
      mode === 'invalid'
        ? 'oops'
        : !schema.required.includes('markdown')
          ? JSON.stringify({ suggestions, unexpected: mode === 'extra' ? true : undefined })
          : JSON.stringify({
              suggestions,
              markdown:
                mode === 'oversized'
                  ? 'x'.repeat(210000)
                  : book || 'Fixture answer' + selected + setting,
              sources: [],
            }),
    );
  if (mode !== 'incomplete')
    console.log('{"type":"turn.completed","usage":{"input_tokens":4,"output_tokens":5}}');
  if (mode === 'nonzero') process.exitCode = 1;
}
