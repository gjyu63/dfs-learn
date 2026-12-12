import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { Agency } from '../../packages/agent-providers/agency.ts';
import { temp } from '../e2e/server.ts';

test('Agency CP isolates each headless run and only commits a validated response', async () => {
  const home = temp();
  const fixture = process.env.DFS_TEST_AGENCY_FIXTURE || resolve('tests/fixtures/agency.mjs');
  const provider = new Agency(home, fixture, fixture);
  try {
    assert.equal((await new Agency(home, './agency').checkAvailability()).available, false);
    assert.equal(
      (await new Agency(home, fixture, resolve(home, 'missing-engine')).checkAvailability())
        .available,
      false,
    );
    assert.equal((await provider.checkAvailability()).available, true);
    for (const [prompt, expected] of Object.entries({
      ok: 'completed',
      wrapped: 'completed',
      project: 'completed',
      suggest: 'suggested',
      invalid: 'failed',
      schema: 'failed',
      'missing-answer': 'failed',
      'missing-result': 'failed',
      'result-error': 'failed',
      error: 'failed',
      large: 'failed',
      hang: 'cancelled',
    })) {
      const events = [];
      for await (const event of provider.generate(
        {
          runId: 'fixture',
          prompt,
          modelId: 'fixture-model',
          timeoutMs: 2000,
          suggestionsOnly: prompt === 'suggest',
          workspacePath: prompt === 'project' ? home : null,
        },
        prompt === 'hang' ? AbortSignal.timeout(350) : new AbortController().signal,
      ))
        events.push(event);
      const last = events.at(-1);
      assert.equal(last?.type, expected, prompt);
      if (last?.type === 'completed')
        assert.equal(
          last.answer.markdown,
          prompt === 'wrapped'
            ? 'An unbroken JSON string can contain a long paragraph. '.repeat(5) +
                '\n\nSecond paragraph.'
            : 'Agency fixture fixture-model',
        );
      if (prompt === 'error' && last?.type === 'failed') assert.equal(last.code, 'auth');
      assert(!JSON.stringify(events).includes('PRIVATE'));
      assert.deepEqual(readdirSync(home), []);
    }
    mkdirSync(resolve(home, '.git'));
    const unsafe = provider.generate(
      { runId: 'unsafe', prompt: 'ok', modelId: null, workspacePath: null, timeoutMs: 2000 },
      new AbortController().signal,
    );
    const unsafeEvents = [];
    for await (const event of unsafe) unsafeEvents.push(event);
    assert.deepEqual(
      unsafeEvents.map((e) => e.type),
      ['failed'],
    );
    assert.deepEqual(readdirSync(home), ['.git']);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('the workspace reader only exposes directory listings and permitted source excerpts', async () => {
  // Match workspace approval even when the OS temp directory is a symlink.
  const project = realpathSync.native(temp()),
    caller = temp();
  const client = new Client({ name: 'fixture', version: '1' });
  try {
    writeFileSync(join(project, 'lesson.txt'), 'First line\nSecond line\n');
    writeFileSync(join(project, '.env'), 'PRIVATE');
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        cwd: caller,
        args: [
          '--import',
          import.meta.resolve('tsx'),
          resolve('packages/agent-providers/workspace-reader.ts'),
          project,
        ],
      }),
    );
    assert.deepEqual((await client.listTools()).tools.map((t) => t.name).sort(), ['list', 'read']);
    const listing = await client.callTool({ name: 'list', arguments: {} });
    assert.deepEqual(listing.content, [
      { type: 'text', text: JSON.stringify({ entries: ['lesson.txt'], total: 1 }) },
    ]);
    const read = await client.callTool({
      name: 'read',
      arguments: { path: 'lesson.txt', startLine: 2 },
    });
    assert.deepEqual(read.content, [{ type: 'text', text: '2: Second line' }]);
    for (const [name, path] of [
      ['read', '.env'],
      ['read', '../lesson.txt'],
      ['list', '..'],
    ]) {
      const denied = await client.callTool({ name, arguments: { path } });
      assert.equal(denied.isError, true);
      assert(!JSON.stringify(denied.content).includes('PRIVATE'));
    }
  } finally {
    await client.close();
    rmSync(caller, { recursive: true, force: true });
    rmSync(project, { recursive: true, force: true });
  }
});

test(
  'installed Agency forwards the full turn to a synthetic Copilot engine',
  {
    skip: !process.env.DFS_TEST_REAL_AGENCY_BIN,
  },
  async () => {
    const home = temp(),
      project = temp();
    const provider = new Agency(
      home,
      process.env.DFS_TEST_REAL_AGENCY_BIN,
      process.env.DFS_TEST_AGENCY_FIXTURE || resolve('tests/fixtures/agency.mjs'),
    );
    try {
      assert.equal((await provider.checkAvailability()).available, true);
      for (const workspacePath of [null, project]) {
        const marker = 'DFS_CHILD_' + randomUUID();
        const events = [];
        for await (const event of provider.generate(
          {
            runId: randomUUID(),
            prompt: marker,
            workspacePath,
            modelId: null,
            timeoutMs: 20000,
          },
          AbortSignal.timeout(20000),
        ))
          events.push(event);
        const last = events.at(-1);
        assert(last?.type === 'completed');
        assert.equal(last.answer.markdown, marker);
        assert.deepEqual(readdirSync(home), []);
      }
    } finally {
      rmSync(home, { recursive: true, force: true });
      rmSync(project, { recursive: true, force: true });
    }
  },
);
