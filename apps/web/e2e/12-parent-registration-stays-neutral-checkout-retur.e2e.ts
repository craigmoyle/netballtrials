import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import * as h from './helpers';

test.beforeEach(async ({ request }) => h.resetE2eFixtures(request));

test('parent registration stays neutral, checkout return stays pending, and ticket has QR/calendar only', async ({ page, request }) => {
  const authCalls: string[] = [];
  const nonLocalRequests: string[] = [];
  page.on('request', (requestEvent) => {
    const url = new URL(requestEvent.url());
    if (url.pathname === '/api/auth/me') authCalls.push(requestEvent.url());
    if (['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol) && !(['localhost', '127.0.0.1'].includes(url.hostname) && [h.WEB_PORT, h.API_PORT].includes(url.port))) nonLocalRequests.push(requestEvent.url());
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/register/${h.fixtures.mainEventId}`);
  await expect(page.getByRole('heading', { name: 'E2E 15/U Ladies' })).toBeVisible();
  await expect(page.getByText(/arrival time 08:30 · start time 09:00/i)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  for (const association of ['Ariels', 'Boroondara', 'MENA', 'Manningham', 'Whitehorse']) {
    await expect(page.getByRole('option', { name: association })).toBeAttached();
  }
  await h.expectAccessible(page);
  await page.getByLabel('Player first name').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Player last name')).toBeFocused();

  await page.getByRole('button', { name: 'Continue to email verification' }).click();
  const summary = page.locator('[aria-labelledby="registration-errors-title"]');
  await expect(summary).toBeFocused();
  await expect(page.locator('#dateOfBirth')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#dateOfBirth')).toHaveAttribute('aria-describedby', 'dateOfBirth-error');

  await page.getByLabel('Player first name').fill('Browser');
  await page.getByLabel('Player last name').fill('Parent');
  await page.getByLabel('Player date of birth').fill('2012-05-04');
  await page.getByLabel('Parent or guardian name').fill('Taylor Parent');
  await page.getByLabel('Parent or guardian email').fill('browser-parent@example.test');
  await page.getByLabel('Parent or guardian mobile').fill('0400000000');
  await page.getByLabel('Member association').selectOption({ label: 'MENA' });
  await page.getByLabel('First position').selectOption('WA');
  await page.locator('#parentAuthorityConfirmed').check();
  await page.getByLabel(/I confirm the player meets these eligibility requirements/).check();
  const sessionId = await h.submitPublicRegistration(page, request);
  await expect(page.getByText(/no real payment will be taken/i)).toBeVisible();
  await expect(page.getByText(/duplicate/i)).toHaveCount(0);
  await page.goto(`/register/${h.fixtures.mainEventId}/pending?session=${encodeURIComponent(sessionId!)}`);
  await expect(page.getByRole('heading', { name: 'Confirming your payment' })).toBeVisible();
  await expect(page.getByText(/Payment received/i)).toHaveCount(0);
  await expect(page.getByRole('img', { name: 'Chisholm Netball logo' })).toBeVisible();
  await expect(page.getByRole('img')).toHaveCount(1);

  // This pre-seeded ticket fixture exercises the ticket page only; the fake Checkout remains pending.
  await page.goto(`/ticket/${h.fixtures.ticketToken}`);
  await expect(page.getByRole('heading', { name: 'Ada Ticket' })).toBeVisible();
  await expect(page.getByText('Arrival time 08:30')).toBeVisible();
  await expect(page.getByText('Start time 09:00')).toBeVisible();
  await expect(page.getByRole('img', { name: /check-in qr code for ada ticket/i })).toBeVisible();
  await expect(page.getByText(/parent1@example\.test/i)).toHaveCount(0);
  await h.expectAccessible(page);
  const [calendar] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: /download trial calendar invite/i }).click(),
  ]);
  expect(calendar.suggestedFilename()).toMatch(/^trials-.+\.ics$/);
  expect(authCalls).toEqual([]);
  expect(nonLocalRequests).toEqual([]);
});
