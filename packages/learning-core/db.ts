import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
const migrations = [
  `CREATE TABLE sessions(id TEXT PRIMARY KEY, data TEXT NOT NULL);
 CREATE TABLE requests(id TEXT PRIMARY KEY, digest TEXT NOT NULL, result TEXT NOT NULL);`,
  `CREATE TABLE workspaces(id TEXT PRIMARY KEY,canonicalPath TEXT UNIQUE NOT NULL,approvedAt TEXT NOT NULL);`,
  `CREATE TABLE books(sessionId TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE, pdf BLOB NOT NULL);`,
  `CREATE TABLE book_text (
    sessionId TEXT NOT NULL REFERENCES books(sessionId) ON DELETE CASCADE,
    page INTEGER NOT NULL, text TEXT NOT NULL, PRIMARY KEY(sessionId, page)
  ) WITHOUT ROWID;
  CREATE TABLE book_index (
    sessionId TEXT PRIMARY KEY REFERENCES books(sessionId) ON DELETE CASCADE,
    total INTEGER NOT NULL, indexed INTEGER NOT NULL, readable INTEGER NOT NULL, chars INTEGER NOT NULL
  );`,
  `ALTER TABLE book_text ADD COLUMN location TEXT;`,
];
export function transaction<T>(db: DatabaseSync, action: () => T) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = action();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
export function database(dir: string) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dir, 'learning.sqlite'));
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
  transaction(db, () => {
    const version = Number(db.prepare('PRAGMA user_version').get()?.user_version);
    if (version > migrations.length) throw Error('Database requires a newer version of DFS Learn');
    migrations.slice(version).forEach((sql) => db.exec(sql));
    db.exec('PRAGMA user_version=' + migrations.length);
  });
  return db;
}
