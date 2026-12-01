import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import * as h from './helpers';

test.beforeEach(async ({ request }) => h.resetE2eFixtures(request));

test('public navigation exposes all sign-in flows and serves the home logo locally', async ({ page }) => {
  const externalRequests: string[] = [];
  page.on('request', (requestEvent) => {
    const url = new URL(requestEvent.url());
    if (['http:', 'https:'].includes(url.protocol) && !['localhost', '127.0.0.1'].includes(url.hostname)) externalRequests.push(requestEvent.url());
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Upcoming trials' })).toBeVisible();
  await h.expectAccessible(page);
  await h.expectSkipNavigation(page);
  const logo = page.getByRole('link', { name: 'Trials home' });
  await expect(logo).toHaveAttribute('href', '/');
  await expect.poll(() => logo.locator('img').evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  const signIn = page.getByRole('navigation', { name: 'Parent, staff and volunteer access' });
  const parentGroup = signIn.getByRole('group', { name: 'Parents, guardians and players' });
  await expect(parentGroup.getByRole('link', { name: 'Manage Registrations' })).toHaveAttribute('href', '/manage-registration');
  await expect(signIn.getByRole('link', { name: 'Admin sign-in' })).toHaveAttribute('href', '/admin');
  await signIn.getByRole('link', { name: 'Admin sign-in' }).click();
  await expect(page).toHaveURL(/\/admin\/login$/);
  await expect(page.getByRole('heading', { name: 'Admin sign-in' })).toBeVisible();
  await h.expectAccessible(page);
  await expect(signIn.getByRole('link', { name: 'Check-in login' })).toHaveAttribute('href', '/check-in');
  await signIn.getByRole('link', { name: 'Check-in login' }).click();
  await expect(page).toHaveURL(/\/check-in$/);
  await expect(page.getByRole('heading', { name: 'Check-in' })).toBeVisible();
  await expect(page.getByLabel('Trial', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Event PIN')).toBeVisible();
  await h.expectAccessible(page);
  expect(externalRequests).toEqual([]);
});

test('shows a recovery screen when an Admin page module fails to load', async ({ page, request }) => {
  await h.signIn(page, request);
  await page.route('**/src/admin/SettingsPage.tsx*', (route) => route.abort());
  await h.openAdminSetup(page, 'Settings');

  await expect(page.getByRole('heading', { name: 'This page couldn’t load' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reload page' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Return to Events' })).toHaveAttribute('href', '/admin/events');
});

test('inactive Communications tabs remain text links on hover', async ({ page, request }) => {
  await h.signIn(page, request);
  await page.getByRole('link', { name: 'Communications', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Events to include' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);

  const associationTab = page.getByRole('button', { name: 'Association messages' });
  const templatesTab = page.getByRole('button', { name: 'Email templates' });
  await expect(associationTab).toHaveAttribute('aria-pressed', 'true');
  await expect(templatesTab).toHaveAttribute('aria-pressed', 'false');
  await templatesTab.hover();
  await expect(templatesTab).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(templatesTab).toHaveCSS('color', 'rgb(60, 16, 37)');
  await expect(associationTab).toHaveCSS('font-weight', '700');
});

test('Vite hot-reloads edits to the mounted web stylesheet', async ({ page }) => {
  const stylesheet = fileURLToPath(new URL('../src/styles.css', import.meta.url));
  const original = await readFile(stylesheet, 'utf8');
  const marker = `hmr-${Date.now()}`;
  await page.goto('/check-in');
  await expect(page.locator('.app-main')).toBeVisible();
  try {
    await writeFile(stylesheet, `${original}\n.app-main { --rancher-hmr-probe: ${marker}; }\n`);
    await expect.poll(() => page.request.get(`/src/styles.css?probe=${marker}`).then((response) => response.text()), { timeout: 12_000 }).toContain(marker);
    await expect.poll(
      () => page.locator('.app-main').evaluate((element) => getComputedStyle(element).getPropertyValue('--rancher-hmr-probe').trim()),
      { timeout: 12_000 },
    ).toBe(marker);
  } finally {
    await page.close();
    await writeFile(stylesheet, original);
  }
});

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
    page.getByRole('link', { name: /download calendar invite/i }).click(),
  ]);
  expect(calendar.suggestedFilename()).toMatch(/^trials-.+\.ics$/);
  expect(authCalls).toEqual([]);
  expect(nonLocalRequests).toEqual([]);
});
