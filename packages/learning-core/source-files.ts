import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  readSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { isAbsolute, resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';
import type { Answer } from '../contracts/index.ts';
import { Problem } from './tree.ts';

export function inside(base: string, path: string) {
  return base === path || path.startsWith(base.endsWith(sep) ? base : base + sep);
}

export function visibleSourcePath(path: string) {
  return (
    !isAbsolute(path) &&
    !/[\\:\x00-\x1f]/.test(path) &&
    path
      .split('/')
      .every(
        (p) =>
          p &&
          !p.startsWith('.') &&
          !/^(credentials|secrets?|id_rsa|id_ed25519|private[-_]?key)(\.|$)|\.(pem|key|pfx|p12|kdbx)$/i.test(
            p,
          ),
      )
  );
}

export function excerpt(root: string, ref: Answer['sources'][number], allowShort = false) {
  const { relativePath: path, startLine, endLine } = ref;
  const invalid = new Problem(
    'Source is unavailable, restricted or outside the permitted line range.',
  );
  if (
    !visibleSourcePath(path) ||
    startLine < 1 ||
    endLine < startLine ||
    endLine - startLine >= 200
  )
    throw invalid;
  const file = resolve(root, path);
  let fd: number | undefined;
  try {
    if (!inside(root, file) || realpathSync(file) !== file) throw invalid;
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const stat = fstatSync(fd),
      current = statSync(file);
    if (
      !stat.isFile() ||
      stat.size > 512 * 1024 ||
      stat.nlink !== 1 ||
      stat.dev !== current.dev ||
      stat.ino !== current.ino ||
      realpathSync(file) !== file
    )
      throw invalid;
    const data = Buffer.alloc(stat.size);
    if (readSync(fd, data, 0, data.length, 0) !== stat.size || data.includes(0)) throw invalid;
    const lines = new TextDecoder('utf-8', { fatal: true }).decode(data).split(/\r?\n/);
    if (lines.at(-1) === '') lines.pop();
    if (startLine > lines.length || (!allowShort && endLine > lines.length)) throw invalid;
    const selected = lines.slice(startLine - 1, endLine);
    if (selected.join('\n').length > 24000) throw invalid;
    return { hash: createHash('sha256').update(data).digest('hex'), lines: selected, startLine };
  } catch {
    throw invalid;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}
