import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { database, transaction } from '../../packages/learning-core/db.ts';
import { temp } from '../e2e/server.ts';
test('migrations reopen and transactions roll back', () => {
  const home = temp(),
    db = database(home);
  assert.throws(() =>
    transaction(db, () => {
      db.exec("INSERT INTO sessions VALUES('a','{}')");
      throw Error();
    }),
  );
  db.close();
  const next = database(home);
  assert.equal(next.prepare('SELECT * FROM sessions').get(), undefined);
  next.close();
  rmSync(home, { recursive: true });
});
