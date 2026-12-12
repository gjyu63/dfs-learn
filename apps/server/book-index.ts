import type { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { epubLocation, bookLimits as limits } from '../../packages/contracts/index.ts';
import { transaction } from '../../packages/learning-core/db.ts';
import { Problem, required } from '../../packages/learning-core/tree.ts';

function status(db: DatabaseSync, id: string) {
  required(db.prepare('SELECT sessionId FROM books WHERE sessionId=?').get(id));
  return (
    (db.prepare('SELECT total,indexed,readable,chars FROM book_index WHERE sessionId=?').get(id) as
      { total: number; indexed: number; readable: number; chars: number } | undefined) ?? {
      total: 0,
      indexed: 0,
      readable: 0,
      chars: 0,
    }
  );
}
export function readyBook(db: DatabaseSync, id: string) {
  const current = status(db, id);
  if (!current.total || current.indexed !== current.total || !current.readable)
    throw new Problem('Prepare a book with selectable text before searching.', 409);
  return current.total;
}

const batch = z.strictObject({
  locations: z.array(epubLocation).max(32).optional(),
  total: z.int().min(1).max(limits.pages),
  start: z.int().nonnegative(),
  pages: z.array(z.string().max(limits.pageChars)).min(1).max(32),
});
export function indexRoutes(router: Router, db: DatabaseSync) {
  router.get('/books/:id/index', (req, res) => res.json(status(db, req.params.id)));
  router.post('/books/:id/index', (req, res) => {
    const id = req.params.id;
    const { total, start, pages, locations } = batch.parse(req.body);
    res.json(
      transaction(db, () => {
        const current = status(db, id);
        if (
          start !== current.indexed ||
          (current.total && current.total !== total) ||
          start + pages.length > total
        )
          throw new Problem('Index changed. Reopen Ask the book to resume.', 409);
        const epub =
          db
            .prepare("SELECT json_extract(data,'$.book.format') AS format FROM sessions WHERE id=?")
            .get(id)?.format === 'epub';
        if (epub !== !!locations || (locations && locations.length !== pages.length))
          throw new Problem('Invalid book locations.');
        const insert = db.prepare('INSERT INTO book_text VALUES (?,?,?,?)');
        for (const [i, text] of pages.entries()) {
          const clean = text.normalize('NFKC').replace(/\s+/gu, ' ').trim();
          if (clean.length > limits.pageChars)
            throw new Problem('A page exceeds the 64,000 character search limit.');
          if (clean) current.readable++;
          current.chars += clean.length;
          if (current.chars > 40000000)
            throw new Problem('This book exceeds the 40 million character search limit.');
          insert.run(id, start + i + 1, clean, locations ? JSON.stringify(locations[i]) : null);
        }
        current.indexed += pages.length;
        current.total = total;
        db.prepare('INSERT OR REPLACE INTO book_index VALUES(?,?,?,?,?)').run(
          id,
          total,
          current.indexed,
          current.readable,
          current.chars,
        );
        return current;
      }),
    );
  });
}
