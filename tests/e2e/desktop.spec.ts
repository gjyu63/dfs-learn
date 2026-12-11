import { test, expect } from '@playwright/test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';
import { createConnection } from 'node:net';
import { create } from './helpers.ts';
import { temp } from './server.ts';

test('desktop launchers open, reuse, authenticate and stop an isolated server', async ({
  page,
}) => {
  const windows = process.platform === 'win32';
  const root = temp();
  const home = join(root, 'test data');
  const cwd = join(root, 'another folder');
  mkdirSync(cwd);
  const env = {
    ...process.env,
    DFS_PROVIDER: 'mock',
    DFS_LEARN_HOME: home,
    PORT: '0',
    DFS_NO_BROWSER: windows ? '1' : '0',
    PATH: root + delimiter + process.env.PATH,
  };
  // Capture the system browser handoff on Unix. Headless Windows runners
  // use the same one-time link without invoking a desktop browser.
  if (!windows) {
    writeFileSync(
      join(root, process.platform === 'darwin' ? 'open' : 'xdg-open'),
      '#!/bin/sh\nprintf %s "$1" > "$DFS_LEARN_HOME/opened"\n',
      { mode: 0o700 },
    );
  }
  const options = { cwd, env, encoding: 'utf8' as const, timeout: 30000 };
  function launch() {
    const output = windows
      ? spawnSync(
          process.env.ComSpec!,
          ['/d', '/s', '/c', '""' + resolve('DFS Learn.cmd') + '""'],
          { ...options, windowsVerbatimArguments: true },
        )
      : spawnSync(resolve('DFS Learn.command'), [], options);
    expect(output.status, output.error?.message || output.stderr).toBe(0);
    const url = new URL(output.stdout.trim());
    if (!windows) expect(readFileSync(join(home, 'opened'), 'utf8')).toBe(url.href);
    return url;
  }
  try {
    const first = launch();
    await page.goto(first.href);
    await expect(page.getByLabel('Root question')).toBeVisible();
    const descriptor = JSON.parse(readFileSync(join(home, 'launcher.json'), 'utf8'));
    if (windows) {
      expect(descriptor.token).toMatch(/^[0-9a-f]{64}$/);
      // A pipe name alone cannot issue links or stop the server.
      await new Promise<void>((done, reject) => {
        const client = createConnection(descriptor.socket, () => client.write('{"stop":true}\n'));
        client.on('data', () => reject(Error('Unexpected unauthenticated response')));
        client.on('error', (e: NodeJS.ErrnoException) => {
          if (e.code !== 'ECONNRESET') reject(e);
        });
        client.on('close', () => done());
      });
    }
    const next = launch();
    expect(next.origin).toBe(first.origin);
    expect(next.hash).not.toBe(first.hash);
    await page.goto('about:blank');
    await page.goto(next.href);
    await expect(page.getByLabel('Root question')).toBeVisible();
    await create(page, 'Started from a desktop shortcut');
    await expect(page.locator('pre code').first()).toBeVisible();
  } finally {
    const stopped = execFileSync(
      process.execPath,
      [resolve('packages/cli/dfs-learn.mjs'), 'stop'],
      options,
    );
    expect(stopped).toContain('Stopping DFS Learn');
    await expect
      .poll(() => {
        try {
          rmSync(root, { recursive: true, force: true });
          return true;
        } catch {
          return false;
        }
      })
      .toBe(true);
  }
});
