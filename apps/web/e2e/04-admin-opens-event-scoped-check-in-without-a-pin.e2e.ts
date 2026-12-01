import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import * as h from './helpers';

test.beforeEach(async ({ request }) => h.resetE2eFixtures(request));

test('Admin opens event-scoped check-in without a PIN', async ({ page, request }) => {
  await h.signIn(page, request);
  const eventDate = await h.adminPatch(page, request, `${h.API_ORIGIN}/api/admin/events/${h.fixtures.mainEventId}`, h.eventDayPatch());
  expect(eventDate.status()).toBe(200);
  await page.getByRole('link', { name: 'E2E 15/U Ladies' }).click();
  await expect(page.getByRole('heading', { name: 'Edit event' })).toBeVisible();
  await h.openEventTool(page, 'Event operations');
  await h.openEventTool(page, 'Admin check-in');
  await expect(page.getByRole('heading', { name: 'E2E 15/U Ladies' })).toBeVisible();
  await expect(page.getByText('Admin check-in', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Event operations' })).toHaveAttribute('href', `/admin/events/${h.fixtures.mainEventId}/operations`);
  await expect(page.getByRole('link', { name: 'Add day-of player' })).toHaveAttribute('href', `/admin/events/${h.fixtures.mainEventId}/day-of-registration`);
  await expect(page.getByLabel('Event PIN')).toHaveCount(0);
  await page.getByRole('link', { name: 'Find the player by name instead' }).click();
  await page.getByLabel('Player name').fill('Arielle Ashford');
  await page.getByRole('button', { name: 'Check in' }).first().click();
  await expect(page.getByRole('status')).toHaveText(/Arielle Ashford, Number 70/);
});
