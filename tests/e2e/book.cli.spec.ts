import { test } from '@playwright/test';
import { searchBook } from './book-search.ts';
for (const id of ['codex', 'claude', 'agency'] as const)
  test(
    id + ' searches a PDF through the configured tools and keeps the branch on reload',
    ({ page }) => searchBook(page, id),
  );
test('EPUB search cites the right chapter and survives reload', ({ page }) =>
  searchBook(page, 'codex', false, true));
