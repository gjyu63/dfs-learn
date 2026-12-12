import { accessSync, constants, existsSync, realpathSync, statSync } from 'node:fs';
import { readdir, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, dirname, join } from 'node:path';
import { excerpt, inside } from '../../packages/learning-core/source-files.ts';
import type { DatabaseSync } from 'node:sqlite';
import { uuid, Problem, now, required } from '../../packages/learning-core/tree.ts';
import type { Answer, Revision } from '../../packages/contracts/index.ts';
type Ref = Answer['sources'][number];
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
