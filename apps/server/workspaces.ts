import {
  accessSync,
  constants,
  closeSync,
  existsSync,
  fstatSync,
  openSync,
  readSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { readdir, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, resolve, sep, dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { uuid, Problem, now, required } from '../../packages/learning-core/tree.ts';
import type { Answer, Revision } from '../../packages/contracts/index.ts';
type Ref = Answer['sources'][number];
function inside(base: string, path: string) {
  return base === path || path.startsWith(base.endsWith(sep) ? base : base + sep);
}
function visibleFolder(name: string) {
  return (
    !name.startsWith('.') &&
    !/[\/\x00-\x1f]/.test(name) &&
    (process.platform !== 'win32' || !/[\\:]/.test(name))
  );
}
export class Workspaces {
  constructor(
    readonly db: DatabaseSync,
    readonly home: string,
  ) {}
  async browse(segments: string[]) {
    try {
      if (!segments.every(visibleFolder)) throw Error();
      const root = await realpath(homedir());
      const data = await realpath(this.home);
      const path = join(root, ...segments);
      if (!inside(root, path) || inside(data, path) || (await realpath(path)) !== path)
        throw Error();
      const entries = await readdir(path, { withFileTypes: true });
      if ((await realpath(path)) !== path) throw Error();
      const folders = entries
        .filter(
          (entry) =>
            entry.isDirectory() && visibleFolder(entry.name) && join(path, entry.name) !== data,
        )
        .map((entry) => entry.name)
        .sort((a, b) => a.localeCompare(b));
      return { path, folders, canSelect: !inside(path, data) && path !== root };
    } catch {
      throw new Problem('Cannot browse this folder. Go up or enter a project path directly.');
    }
  }
  validate(path: string) {
    if (!isAbsolute(path)) throw new Problem('Enter an absolute local directory path.');
    let root: string;
    try {
      root = realpathSync.native(path);
      if (!statSync(root).isDirectory()) throw Error();
      accessSync(root, constants.R_OK | constants.X_OK);
    } catch {
      throw new Problem('Workspace unavailable. Choose a readable directory.');
    }
    const data = realpathSync.native(this.home);
    if (inside(root, data) || inside(data, root))
      throw new Problem('Choose a workspace separate from DFS Learn data.');
    const home = realpathSync.native(homedir());
    for (let p = root; p !== dirname(p) && p !== home; p = dirname(p)) {
      if (
        existsSync(join(p, '.codex', 'config.toml')) ||
        existsSync(join(p, '.codex', 'hooks.json'))
      )
        throw new Problem(
          'Project Codex configuration or hooks detected. Use a reviewed folder without these files.',
        );
      if (existsSync(join(p, '.git'))) break;
    }
    return root;
  }
  register(path: string, approved: boolean) {
    const canonicalPath = this.validate(path);
    if (!approved) return { canonicalPath };
    if (path !== canonicalPath)
      throw new Problem('Workspace changed. Confirm the canonical path again.');
    this.db
      .prepare(
        'INSERT INTO workspaces VALUES (?,?,?) ON CONFLICT(canonicalPath) DO UPDATE SET approvedAt=excluded.approvedAt',
      )
      .run(uuid(), canonicalPath, now());
    return this.db.prepare('SELECT * FROM workspaces WHERE canonicalPath=?').get(canonicalPath);
  }
  get(id?: string | null) {
    if (!id) return null;
    const path = String(
      required(this.db.prepare('SELECT * FROM workspaces WHERE id=?').get(id)).canonicalPath,
    );
    if (this.validate(path) !== path)
      throw new Problem('Workspace moved. Review it in session settings.');
    return path;
  }
  verify(id: string | null | undefined, ref: Ref) {
    ref = { ...ref, relativePath: ref.relativePath.replace(/^(?:\.\/)+/, '') || ref.relativePath };
    try {
      const root = this.get(id);
      if (!root) throw Error();
      const { hash } = excerpt(root, ref);
      return { ...ref, contentHash: hash, status: 'verified' as const };
    } catch {
      return { ...ref, contentHash: null, status: 'unverified' as const };
    }
  }
  open(revision: Revision, index: number) {
    const ref = required(revision.sources[index]),
      root = this.get(revision.workspaceId);
    if (!root || !ref.contentHash || ref.status !== 'verified')
      throw new Problem('Source was not verified.');
    const data = excerpt(root, ref);
    return { ...data, status: data.hash === ref.contentHash ? 'verified' : 'stale' };
  }
}
export function excerpt(root: string, ref: Ref) {
  const { relativePath: path, startLine, endLine } = ref;
  const invalid = new Problem(
    'Source is unavailable, restricted or outside the permitted line range.',
  );
  if (
    isAbsolute(path) ||
    /[\\:\x00-\x1f]/.test(path) ||
    path
      .split('/')
      .some(
        (p) =>
          !p ||
          p.startsWith('.') ||
          /^(credentials|secrets?|id_rsa|id_ed25519|private[-_]?key)(\.|$)|\.(pem|key|pfx|p12|kdbx)$/i.test(
            p,
          ),
      )
  )
    throw invalid;
  if (startLine < 1 || endLine < startLine || endLine - startLine >= 200) throw invalid;
  const file = resolve(root, path);
  let fd: number | undefined;
  try {
    if (!inside(root, file) || realpathSync(file) !== file) throw invalid;
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const stat = fstatSync(fd),
      current = statSync(file);
    const limit = 512 * 1024;
    if (
      !stat.isFile() ||
      stat.size > limit ||
      stat.nlink !== 1 ||
      stat.dev !== current.dev ||
      stat.ino !== current.ino ||
      realpathSync(file) !== file
    )
      throw invalid;
    const data = Buffer.alloc(stat.size);
    if (readSync(fd, data, 0, data.length, 0) !== stat.size || data.includes(0)) throw invalid;
    const content = new TextDecoder('utf-8', { fatal: true }).decode(data);
    const lines = content.split(/\r?\n/);
    if (lines.at(-1) === '') lines.pop();
    if (endLine > lines.length) throw invalid;
    const selected = lines.slice(startLine - 1, endLine);
    if (selected.join('\n').length > 24000) throw invalid;
    return { hash: createHash('sha256').update(data).digest('hex'), lines: selected, startLine };
  } catch {
    throw invalid;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}
