#!/usr/bin/env node
import { existsSync } from 'node:fs';
const args = process.argv.slice(2);
const protections = [
  '--restricted',
  '--strict-mcp-config',
  '--disable-slash-commands',
  '--no-session-persistence',
  '--no-chrome',
];
const value = (flag) => args[args.indexOf(flag) + 1];
if (args.includes('--version')) console.log('2.1.311 (Claude Code)');
else if (args.includes('--help'))
  console.log(
    [
      ...protections,
      '--json-schema',
      '--tools',
      '--allowedTools',
      '--permission-mode',
      '--add-dir',
    ].join(' '),
  );
else if (args.includes('auth')) console.log(JSON.stringify({ loggedIn: true, email: 'PRIVATE' }));
else if (args.includes('--input-format')) {
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  const request = JSON.parse(input);
  if (
    request.type !== 'control_request' ||
    request.request.subtype !== 'initialize' ||
    !protections.every((flag) => args.includes(flag)) ||
    value('--tools') !== ''
  )
    process.exit(10);
  console.log(
    JSON.stringify({
      type: 'control_response',
      response: {
        subtype: 'success',
        request_id: request.request_id,
        response: {
          account: 'PRIVATE',
          models: [
            {
              value: 'default',
              displayName: 'Default',
              supportedEffortLevels: ['low', 'medium', 'high'],
            },
            {
              value: 'sonnet',
              displayName: 'Sonnet',
              supportedEffortLevels: ['low', 'medium', 'high'],
            },
            { value: 'opus', displayName: 'Opus', supportedEffortLevels: ['high', 'max'] },
            { value: 'haiku', displayName: 'Haiku' },
          ],
        },
      },
    }),
  );
} else {
  if (
    !args.includes('--print') ||
    !protections.every((flag) => args.includes(flag)) ||
    value('--permission-mode') !== 'dontAsk' ||
    value('--output-format') !== 'json' ||
    !JSON.parse(value('--settings')).disableAllHooks ||
    !existsSync('.dfs-owned') ||
    args.includes('--dangerously-skip-permissions') ||
    process.env.ANTHROPIC_API_KEY
  )
    process.exit(3);
  if (args.includes('--add-dir')) {
    if (value('--tools') !== 'Read,Glob,Grep' || value('--allowedTools') !== 'Read,Glob,Grep')
      process.exit(4);
  } else if (value('--tools') !== '') process.exit(5);
  let prompt = '';
  for await (const chunk of process.stdin) prompt += chunk;
  if (!prompt) process.exit(6);
  if (
    args.includes('--add-dir') &&
    prompt.includes('Context (JSON)') &&
    !prompt.endsWith(JSON.stringify(value('--add-dir')))
  )
    process.exit(7);
  if (prompt === 'hang') {
    process.on('SIGTERM', () => {});
    setInterval(() => {}, 1000);
  } else {
    const schema = JSON.parse(value('--json-schema'));
    const data = {
      suggestions: [
        'Why is this useful?',
        'How do the steps fit together?',
        'What changes at the boundary?',
      ],
    };
    if (schema.required.includes('markdown')) {
      data.markdown =
        'Claude fixture ' +
        (args.includes('--model') ? value('--model') : 'default') +
        (args.includes('--effort') ? ' ' + value('--effort') : '');
      if (args.includes('--mcp-config')) {
        if (value('--allowedTools') !== 'mcp__dfs_book__search_book,mcp__dfs_book__read_page')
          process.exit(8);
        data.markdown = await (
          await import('./book-tools.mjs')
        ).consult(JSON.parse(value('--mcp-config')).mcpServers.dfs_book.url, prompt);
      }
      data.sources = [];
    }
    if (prompt === 'invalid') data.suggestions.pop();
    if (prompt === 'malformed') console.log('not json');
    else
      console.log(
        JSON.stringify({
          type: 'result',
          subtype: 'success',
          is_error: prompt === 'error',
          result: 'PRIVATE',
          structured_output: data,
          usage: { input_tokens: 13, output_tokens: 9 },
        }),
      );
    if (prompt === 'nonzero') process.exitCode = 1;
  }
}
