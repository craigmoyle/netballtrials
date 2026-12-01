import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import * as h from './helpers';

test.beforeEach(async ({ request }) => h.resetE2eFixtures(request));

test('Admin searches a player history without exposing parent or payment details', async ({ page, request }) => {
  await h.signIn(page, request);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('link', { name: 'Player history' }).click();
  await expect(page.getByRole('heading', { name: 'Player history' })).toBeVisible();
  await page.getByLabel('Player full name').fill('Arielle Ashford');
  await page.getByLabel('Date of birth').fill('2012-04-02');
  await page.getByRole('button', { name: 'Search history' }).click();
  await expect(page.getByRole('heading', { name: 'Possible matching registrations' })).toBeVisible();
  const history = page.getByRole('table', { name: 'Trial records for Arielle Ashford' });
  await expect(history.getByRole('row', { name: /2027-09-12.*E2E 15\/U Ladies/ })).toContainText('GS');
  await expect(page.getByText('Scroll horizontally to compare all trial details.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(history).not.toContainText(/parent1@example\.test|paymentIntentId|amountCents/i);
  await h.expectAccessible(page);
});
