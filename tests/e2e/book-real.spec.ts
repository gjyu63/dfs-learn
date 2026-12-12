import { test } from '@playwright/test';
import { searchBook } from './book-search.ts';
test.use({ trace: 'off', screenshot: 'off' });
for (const id of ['codex', 'claude'] as const)
  test(
    id +
      ' searches a synthetic ' +
      (process.env.DFS_BOOK_FORMAT === 'epub' ? 'EPUB' : 'PDF') +
      ' and verifies a follow-up',
    async ({ page }) => {
      test.setTimeout(420000);
      if (process.env.DFS_BOOK_LIVE !== '1')
        throw Error('Requires DFS_BOOK_LIVE=1 and two authorized launches per provider.');
      await searchBook(page, id, true, process.env.DFS_BOOK_FORMAT === 'epub');
    },
  );
