import type { DatabaseSync } from 'node:sqlite';
import { transaction } from '../../packages/learning-core/db.ts';
import { now, required, live } from '../../packages/learning-core/tree.ts';
import type { Session } from '../../packages/contracts/index.ts';
export class Store {
  constructor(readonly db: DatabaseSync) {}
  list() {
    return this.db
      .prepare(
        "SELECT id,json_extract(data,'$.title') AS title FROM sessions ORDER BY json_extract(data,'$.updatedAt') DESC,rowid DESC",
      )
      .all();
  }
  get(id: string): Session {
    const row = this.db.prepare('SELECT data FROM sessions WHERE id=?').get(id);
    return JSON.parse(String(required(row).data));
  }
  lookup(
    id: string,
    collection: 'nodes' | 'runs' | 'revisions' = 'nodes',
    field: 'id' | 'deletionGroupId' = 'id',
  ) {
    const row = this.db
      .prepare(
        `SELECT s.id FROM sessions s, json_each(s.data,'$.${collection}') item WHERE json_extract(item.value,'$.${field}')=?`,
      )
      .get(id);
    return String(required(row).id);
  }
  save(s: Session) {
    live(s, s.activeNodeId);
    s.updatedAt = now();
    this.db
      .prepare('INSERT INTO sessions VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data')
      .run(s.id, JSON.stringify(s));
    return s;
  }
  edit(id: string, fn: (s: Session) => void) {
    return transaction(this.db, () => {
      const s = this.get(id);
      fn(s);
      return this.save(s);
    });
  }
}
