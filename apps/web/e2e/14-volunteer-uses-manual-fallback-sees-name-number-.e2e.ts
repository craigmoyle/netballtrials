import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import * as h from './helpers';

test.beforeEach(async ({ request }) => h.resetE2eFixtures(request));

test('volunteer uses manual fallback, sees name/number, live count and undo without parent contacts', async ({ page, request }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await h.signIn(page, request);
  const eventDate = await h.adminPatch(page, request, `${h.API_ORIGIN}/api/admin/events/${h.fixtures.mainEventId}`, h.eventDayPatch());
  expect(eventDate.status()).toBe(200);
  await page.goto(`/check-in?eventId=${encodeURIComponent(h.fixtures.mainEventId)}`);
  await expect(page.getByLabel('Event ID')).toHaveValue(h.fixtures.mainEventId);
  await page.getByLabel('Event PIN').fill('482193');
  await page.getByRole('button', { name: 'Start check-in' }).click();
  await expect(page.getByRole('heading', { name: 'E2E 15/U Ladies' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Trials home' })).toHaveAttribute('href', '/');
  await expect(page.getByRole('navigation', { name: 'Staff and volunteer access' })).toHaveCount(0);
  await expect(page.getByText('69 of 70 checked in')).toBeVisible();
  await h.expectAccessible(page);
  await h.expectSkipNavigation(page);
  await page.getByRole('link', { name: 'Find the player by name instead' }).click();
  await page.getByLabel('Player name').fill('Arielle Ashford');
  await page.getByRole('button', { name: 'Check in' }).click();
  await expect(page.getByRole('status')).toHaveText(/Arielle Ashford, Number 70/);
  await expect(page.getByText('70 of 70 checked in')).toBeVisible();
  await expect(page.getByText(/parent1@example\.test/)).toHaveCount(0);
  await h.expectAccessible(page);
  await page.getByRole('button', { name: 'Undo last check-in' }).click();
  await expect(page.getByText('69 of 70 checked in')).toBeVisible();
  expect(pageErrors).toEqual([]);
});
