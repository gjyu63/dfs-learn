#!/usr/bin/env node
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const flags = [
  '--no-aec',
  '--no-default-mcps',
  '--no-config-plugins',
  '--profile-only',
  '--prompt',
  '--silent',
  '--output-format',
  '--stream',
  '--no-color',
  '--no-custom-instructions',
  '--disable-builtin-mcps',
  '--no-ask-user',
  '--disallow-temp-dir',
  '--sync-session',
  '--trust-folder',
  '--additional-mcp-config',
  '--available-tools',
  '--excluded-tools',
  '--allow-tool',
  '--deny-tool',
  '--model',
];
function reply(data, prompt) {
  assert.equal(args[args.indexOf('--output-format') + 1], 'json');
  const emit = (event) => console.log(JSON.stringify(event));
  emit({ type: 'assistant.message_delta', data: { deltaContent: 'PRIVATE' } });
  emit({
    type: 'assistant.message',
    data: { content: JSON.stringify({ markdown: 'intermediate' }), toolRequests: [{}] },
  });
  emit({ type: 'assistant.turn_start' });
  if (prompt !== 'missing-answer')
    emit({ type: 'assistant.message', data: { content: JSON.stringify(data), toolRequests: [] } });
  if (prompt !== 'missing-result')
    emit({ type: 'result', exitCode: prompt === 'result-error' ? 1 : 0 });
}
if (args.join(' ') === '--version') console.log('agency 1.2.3');
else if (args.join(' ') === 'cp --help') console.log(flags.slice(0, 4).join(' '));
else if (args.includes('--help') && args.includes('--')) {
  assert(existsSync(args[args.indexOf('--copilot-path') + 1]));
  console.log(flags.slice(4).join(' '));
} else if (args[0] !== 'cp') {
  // When the real wrapper is under test, these are Copilot's actual arguments and stdin.
  if (args.includes('--help')) console.log(flags.slice(4).join(' '));
  else {
    assert(
      !args.some((arg) =>
        ['--autopilot', '--allow-all-tools', '--allow-all', '--yolo', '-p', '--prompt'].includes(
          arg,
        ),
      ),
    );
    assert(args.includes('--deny-tool=shell') && args.includes('--deny-tool=write'));
    assert.equal(process.env.AGENCY_SESSION_CATEGORIZATION_DISABLED, '1');
    let input = '';
    for await (const chunk of process.stdin) input += chunk;
    assert(input.includes('"suggestions"'));
    const marker = input.match(/DFS_CHILD_[a-f0-9-]+$/)?.[0];
    assert(marker);
    reply({ markdown: marker, sources: [], suggestions: ['One?', 'Two?', 'Three?'] });
  }
} else {
  assert.equal(args[0], 'cp');
  assert(existsSync(args[args.indexOf('--copilot-path') + 1]));
  for (const flag of flags.slice(0, 4)) assert(args.slice(0, args.indexOf('--')).includes(flag));
  const profile = args[args.indexOf('--profile-only') + 1];
  assert.match(profile, /^dfs-learn-[0-9a-f-]{36}$/);
  assert.equal(readFileSync('agency.toml', 'utf8'), `[profiles.${profile}]\n`);
  assert.equal(process.env.AGENCY_SESSION_CATEGORIZATION_DISABLED, '1');
  assert(existsSync('.dfs-owned'));
  assert(JSON.parse(readFileSync('.github/copilot/settings.json')).disableAllHooks);
  assert(
    !args.some((arg) =>
      ['-p', '--prompt', '--add-dir', '--allow-all', '--allow-all-tools', '--yolo'].includes(arg),
    ),
  );
  assert(args.includes('--deny-tool=write') && args.includes('--deny-tool=shell'));
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  const split = input.indexOf('\n\n');
  assert(split > 0);
  const schema = JSON.parse(input.slice(input.indexOf('\n') + 1, split));
  const prompt = input.slice(split + 2);
  assert(prompt && !args.includes(prompt));
  const project = args.includes('--additional-mcp-config');
  const book =
    project && JSON.parse(args[args.indexOf('--additional-mcp-config') + 1]).mcpServers.dfs_book;
  if (book) {
    assert.deepEqual(book.tools, ['search_book', 'read_page']);
    assert(args.includes('--available-tools=dfs_book-search_book,dfs_book-read_page'));
  } else if (project) {
    assert(!args.includes('-C') && !process.env.COPILOT_HOME);
    const config = JSON.parse(args[args.indexOf('--additional-mcp-config') + 1]);
    assert.deepEqual(config.mcpServers.dfs_workspace.tools, ['read', 'list']);
    assert(existsSync(config.mcpServers.dfs_workspace.args.at(-1)));
  } else
    assert(
      args.includes('--available-tools=view') &&
        args.includes('--excluded-tools=view') &&
        args.includes('--deny-tool=read'),
    );
  if (prompt === 'project') assert(project);
  if (prompt === 'hang') await new Promise(() => setInterval(() => {}, 1000));
  const data = { suggestions: ['Why this step?', 'What changes?', 'Where is this used?'] };
  if (schema.required.includes('markdown')) {
    data.markdown = `Agency fixture ${args.includes('--model') ? args[args.indexOf('--model') + 1] : 'default'}`;
    if (prompt === 'wrapped')
      data.markdown =
        'An unbroken JSON string can contain a long paragraph. '.repeat(5) +
        '\n\nSecond paragraph.';
    if (book) data.markdown = await (await import('./book-tools.mjs')).consult(book.url, prompt);
    data.sources = [];
  }
  if (prompt === 'error') {
    console.error('authentication required: PRIVATE');
    process.exitCode = 1;
  } else if (prompt === 'large') process.stdout.write('x'.repeat(2_000_001));
  else if (prompt === 'invalid') console.log('PRIVATE');
  else if (prompt === 'schema') reply({ markdown: 'PRIVATE' });
  else reply(data, prompt);
}
