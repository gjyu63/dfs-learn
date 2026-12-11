import { expect, type Page } from '@playwright/test';
import type { Session } from '../../packages/contracts/index.ts';
export const snapshot = (page: Page): Promise<Session> =>
  page.evaluate(async () =>
    fetch('/api/v1/sessions/' + localStorage.getItem('session')).then((r) => r.json()),
  );
export async function create(page: Page, question: string) {
  await page.getByLabel('Root question').fill(question);
  await page.getByRole('button', { name: 'Start learning' }).click();
  await expect(page.getByRole('heading', { name: question, exact: true })).toBeVisible();
}
