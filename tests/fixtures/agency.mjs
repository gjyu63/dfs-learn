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
  '--stream',
  '--no-color',
  '--no-custom-instructions',
  '--disable-builtin-mcps',
  '--no-ask-user',
  '--disallow-temp-dir',
  '--sync-session',
  '--trust-folder',
  '--available-tools',
  '--excluded-tools',
  '--allow-tool',
  '--deny-tool',
  '--model',
];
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
    console.log(
      JSON.stringify({ markdown: marker, sources: [], suggestions: ['One?', 'Two?', 'Three?'] }),
    );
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
  const project = args.includes('--available-tools=view,glob,grep');
  if (project)
    assert(args.some((arg) => arg.startsWith('--allow-tool=read(') && arg.endsWith('/**)')));
  else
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
    data.sources = [];
  }
  if (prompt === 'error') {
    console.error('authentication required: PRIVATE');
    process.exitCode = 1;
  } else if (prompt === 'large') process.stdout.write('x'.repeat(2_000_001));
  else if (prompt === 'invalid') console.log('PRIVATE');
  else if (prompt === 'schema') console.log('{"markdown":"PRIVATE"}');
  else console.log(JSON.stringify(data));
}
