import { readdir, realpath } from 'node:fs/promises';
import { resolve, isAbsolute } from 'node:path';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { excerpt, inside, visibleSourcePath } from '../learning-core/source-files.ts';

const root = process.argv[2];
if (!root || !isAbsolute(root) || (await realpath(root)) !== root)
  throw Error('Expected the canonical approved workspace.');
const server = new McpServer({ name: 'dfs-workspace', version: '1' });
const text = (value: string) => ({ content: [{ type: 'text' as const, text: value }] });
server.registerTool(
  'read',
  {
    description: 'Read numbered source lines from a repository-relative file. Use forward slashes.',
    inputSchema: {
      path: z.string().max(1024),
      startLine: z.int().positive().default(1),
      count: z.int().min(1).max(200).default(100),
    },
  },
  ({ path, startLine, count }) => {
    const { lines } = excerpt(
      root,
      { relativePath: path, startLine, endLine: startLine + count - 1 },
      true,
    );
    return text(lines.map((line, i) => `${startLine + i}: ${line}`).join('\n'));
  },
);
server.registerTool(
  'list',
  {
    description:
      'List files and subfolders at a repository-relative path; omit path for the root. Returns up to 100 names; use offset for the next page.',
    inputSchema: {
      path: z.string().max(1024).default(''),
      offset: z.int().nonnegative().default(0),
    },
  },
  async ({ path, offset }) => {
    if (path && !visibleSourcePath(path)) throw Error('Folder is restricted.');
    const dir = resolve(root, path);
    try {
      if (!inside(root, dir) || (await realpath(dir)) !== dir) throw Error();
      const entries = await readdir(dir, { withFileTypes: true });
      if ((await realpath(dir)) !== dir) throw Error();
      const names = entries
        .filter((e) => (e.isFile() || e.isDirectory()) && visibleSourcePath(e.name))
        .map((e) => e.name + (e.isDirectory() ? '/' : ''))
        .sort();
      return text(
        JSON.stringify({ entries: names.slice(offset, offset + 100), total: names.length }),
      );
    } catch {
      throw Error('Folder is unavailable or restricted.');
    }
  },
);
await server.connect(new StdioServerTransport());
