import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { melbourneDateKey } from '@netball-trials/types';

type Fixtures = {
  mainEventId: string;
  ticketToken: string;
  adminEmail: string;
};

const WEB_PORT = process.env.E2E_WEB_PORT ?? '5173';
const API_PORT = process.env.E2E_API_PORT ?? '3000';
const API_ORIGIN = `http://localhost:${API_PORT}`;
const CONTROL_ORIGIN = `http://localhost:${process.env.E2E_CONTROL_PORT ?? '3001'}`;
let fixtures: Fixtures;

async function expectSkipNavigation(page: Page): Promise<void> {
  const skipLink = page.getByRole('link', { name: 'Skip to main content' });
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Tab');
  await expect(skipLink).toBeFocused();
  const box = await skipLink.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height).toBeLessThan(80);
  await page.keyboard.press('Enter');
  await expect(page.locator('#main-content')).toBeFocused();
}

async function signIn(page: Page, request: APIRequestContext): Promise<void> {
  await page.goto('/');
  await page.getByRole('link', { name: 'Admin sign-in' }).click();
  await expect(page).toHaveURL(/\/admin\/login$/);
  await page.getByLabel('Email').fill(fixtures.adminEmail);
  await page.getByRole('button', { name: /send link/i }).click();
  await expect(page.getByRole('heading', { name: /check your email/i })).toBeVisible();
  const outbox = await request.get(`${CONTROL_ORIGIN}/__test/outbox?to=${encodeURIComponent(fixtures.adminEmail)}`).then((response) => response.json());
  const email = outbox.messages.find((message: { subject: string }) => message.subject.includes('Sign in'));
  const link = email?.text.match(/https?:\/\/[^\s]+/)?.[0];
  expect(link).toBeTruthy();
  await page.goto(link!);
  await page.getByRole('button', { name: 'Continue to Admin sign-in' }).click();
  await expect(page.getByRole('heading', { name: 'Events' })).toBeVisible();
  await page.goto('/');
  await page.getByRole('link', { name: 'Admin sign-in' }).click();
  await expect(page.getByRole('heading', { name: 'Events' })).toBeVisible();
  await expectSkipNavigation(page);
}

async function openAdminSetup(page: Page, name: string): Promise<void> {
  const menu = page.locator('nav[aria-label="Administration"] details.admin-setup-menu');
  if (!await menu.evaluate((element) => (element as HTMLDetailsElement).open)) await menu.locator('summary').click();
  await menu.getByRole('link', { name, exact: true }).click();
}

async function openEventTool(page: Page, name: string): Promise<void> {
  const nav = page.getByRole('navigation', { name: 'Event workflows' });
  await expect(nav).toBeVisible();
  const toggle = nav.getByRole('button', { name: /^Event tools/ });
  if (await toggle.isVisible() && (await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await nav.getByRole('link', { name, exact: true }).click();
}

// The public form confirms email first; the verified parent then continues to fake Checkout.
async function submitPublicRegistration(page: Page, request: APIRequestContext): Promise<string> {
  const email = await page.getByLabel('Parent or guardian email').inputValue();
  const response = page.waitForResponse((candidate) => candidate.request().method() === 'POST' && /\/api\/public\/events\/[^/]+\/registrations$/.test(new URL(candidate.url()).pathname));
  await page.getByRole('button', { name: 'Continue to email verification' }).click();
  expect(await (await response).json()).toEqual({ status: 'received' });
  await expect(page.getByRole('heading', { name: 'Confirm your email' })).toBeVisible();

  const outbox = await request.get(`${CONTROL_ORIGIN}/__test/outbox?to=${encodeURIComponent(email)}`).then((result) => result.json());
  const verification = outbox.messages.find((message: { subject: string }) => message.subject.endsWith('Confirm your Netball Trials email'));
  const verificationLink = verification?.text.match(/https?:\/\/[^\s]+/)?.[0];
  expect(verificationLink).toBeTruthy();
  await page.goto(verificationLink!);
  await page.getByRole('button', { name: 'Confirm email and continue' }).click();
  await expect(page.getByRole('heading', { name: 'Manage registrations' })).toBeVisible();
  await expect(page.getByText(/Email confirmed; payment is still pending/i)).toBeVisible();

  const checkoutResponse = page.waitForResponse((candidate) => candidate.request().method() === 'POST' && /\/api\/parent\/registrations\/[^/]+\/checkout$/.test(new URL(candidate.url()).pathname));
  await page.getByRole('button', { name: 'Continue to Checkout' }).click();
  const checkout = await (await checkoutResponse).json() as { simulationToken?: string };
  expect(checkout.simulationToken).toBeTruthy();
  await expect(page.getByRole('heading', { name: 'Test payment simulation' })).toBeVisible();
  return checkout.simulationToken!;
}

// Roster-change tools on the Full Game List start collapsed so assignments lead.
async function openRosterChanges(page: Page): Promise<void> {
  const disclosure = page.locator('details.game-roster-changes');
  if (!(await disclosure.evaluate((element) => (element as HTMLDetailsElement).open))) {
    await disclosure.getByText('Roster changes').click();
  }
}

function workspace(page: Page) {
  return page.locator('main > section');
}

async function adminGet(page: Page, request: APIRequestContext, url: string) {
  const session = (await page.context().cookies(API_ORIGIN)).find((cookie) => cookie.name === 'nt_session');
  expect(session, 'verified browser session cookie').toBeTruthy();
  return request.get(url, { headers: { cookie: `nt_session=${session!.value}` } });
}

async function adminPost(page: Page, request: APIRequestContext, url: string, data: unknown) {
  const session = (await page.context().cookies(API_ORIGIN)).find((cookie) => cookie.name === 'nt_session');
  expect(session, 'verified browser session cookie').toBeTruthy();
  return request.post(url, { headers: { cookie: `nt_session=${session!.value}` }, data });
}

async function adminPatch(page: Page, request: APIRequestContext, url: string, data: unknown) {
  const session = (await page.context().cookies(API_ORIGIN)).find((cookie) => cookie.name === 'nt_session');
  expect(session, 'verified browser session cookie').toBeTruthy();
  return request.patch(url, { headers: { cookie: `nt_session=${session!.value}` }, data });
}

function eventDayPatch() {
  return {
    eventDate: melbourneDateKey(new Date()),
    registrationClosesAt: new Date(Date.now() - 24 * 60 * 60_000).toISOString(),
  };
}

async function expectAccessible(page: Page): Promise<void> {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(result.violations.map((violation) => ({
    id: violation.id,
    impact: violation.impact,
    description: violation.description,
    nodes: violation.nodes.map((node) => node.target),
  }))).toEqual([]);
}

test.beforeEach(async ({ request }) => {
  const ready = await request.get(`${CONTROL_ORIGIN}/__test/ready`);
  expect(ready.ok()).toBeTruthy();
  expect(await ready.json()).toEqual({ status: 'ready' });
  const response = await request.post(`${CONTROL_ORIGIN}/__test/reset`);
  expect(response.ok()).toBeTruthy();
  fixtures = await response.json();
});

test('public navigation exposes all sign-in flows and serves the home logo locally', async ({ page }) => {
  const externalRequests: string[] = [];
  page.on('request', (requestEvent) => {
    const url = new URL(requestEvent.url());
    if (['http:', 'https:'].includes(url.protocol) && !['localhost', '127.0.0.1'].includes(url.hostname)) externalRequests.push(requestEvent.url());
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Upcoming trials' })).toBeVisible();
  await expectAccessible(page);
  await expectSkipNavigation(page);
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
  await expectAccessible(page);
  await expect(signIn.getByRole('link', { name: 'Check-in login' })).toHaveAttribute('href', '/check-in');
  await signIn.getByRole('link', { name: 'Check-in login' }).click();
  await expect(page).toHaveURL(/\/check-in$/);
  await expect(page.getByRole('heading', { name: 'Check-in' })).toBeVisible();
  await expect(page.getByLabel('Trial', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Event PIN')).toBeVisible();
  await expectAccessible(page);
  expect(externalRequests).toEqual([]);
});

test('shows a recovery screen when an Admin page module fails to load', async ({ page, request }) => {
  await signIn(page, request);
  await page.route('**/src/admin/SettingsPage.tsx*', (route) => route.abort());
  await openAdminSetup(page, 'Settings');

  await expect(page.getByRole('heading', { name: 'This page couldn’t load' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reload page' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Return to Events' })).toHaveAttribute('href', '/admin/events');
});

test('inactive Communications tabs remain text links on hover', async ({ page, request }) => {
  await signIn(page, request);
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
    if (['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol) && !(['localhost', '127.0.0.1'].includes(url.hostname) && [WEB_PORT, API_PORT].includes(url.port))) nonLocalRequests.push(requestEvent.url());
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/register/${fixtures.mainEventId}`);
  await expect(page.getByRole('heading', { name: 'E2E 15/U Ladies' })).toBeVisible();
  await expect(page.getByText(/arrival time 08:30 · start time 09:00/i)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  for (const association of ['Ariels', 'Boroondara', 'MENA', 'Manningham', 'Whitehorse']) {
    await expect(page.getByRole('option', { name: association })).toBeAttached();
  }
  await expectAccessible(page);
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
  const sessionId = await submitPublicRegistration(page, request);
  await expect(page.getByText(/no real payment will be taken/i)).toBeVisible();
  await expect(page.getByText(/duplicate/i)).toHaveCount(0);
  await page.goto(`/register/${fixtures.mainEventId}/pending?session=${encodeURIComponent(sessionId!)}`);
  await expect(page.getByRole('heading', { name: 'Confirming your payment' })).toBeVisible();
  await expect(page.getByText(/Payment received/i)).toHaveCount(0);
  await expect(page.getByRole('img', { name: 'Chisholm Netball logo' })).toBeVisible();
  await expect(page.getByRole('img')).toHaveCount(1);

  // This pre-seeded ticket fixture exercises the ticket page only; the fake Checkout remains pending.
  await page.goto(`/ticket/${fixtures.ticketToken}`);
  await expect(page.getByRole('heading', { name: 'Ada Ticket' })).toBeVisible();
  await expect(page.getByText('Arrival time 08:30')).toBeVisible();
  await expect(page.getByText('Start time 09:00')).toBeVisible();
  await expect(page.getByRole('img', { name: /check-in qr code for ada ticket/i })).toBeVisible();
  await expect(page.getByText(/parent1@example\.test/i)).toHaveCount(0);
  await expectAccessible(page);
  const [calendar] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: /download calendar invite/i }).click(),
  ]);
  expect(calendar.suggestedFilename()).toMatch(/^trials-.+\.ics$/);
  expect(authCalls).toEqual([]);
  expect(nonLocalRequests).toEqual([]);
});

test('admin logs in, controls events, exports roster, reviews and messages', async ({ page, request }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  const unauthorized = await request.get(`${API_ORIGIN}/api/admin/events/${fixtures.mainEventId}/roster`);
  const unauthorizedExport = await request.post(`${API_ORIGIN}/api/admin/events/${fixtures.mainEventId}/roster/print`);
  expect(unauthorized.status()).toBe(401);
  expect(unauthorizedExport.status()).toBe(401);
  await signIn(page, request);
  const trial = await adminGet(page, request, `${API_ORIGIN}/api/admin/events/${fixtures.mainEventId}`).then((response) => response.json());
  expect(trial).toMatchObject({ competitionYear: 2027, courts: 3, rank1Min: 2, rank2Min: 1, rank3Min: 0 });
  const seededRoster = await adminGet(page, request, `${API_ORIGIN}/api/admin/events/${fixtures.mainEventId}/roster`).then((response) => response.json());
  expect(seededRoster.registrations).toHaveLength(70);
  const seededAssociations = await adminGet(page, request, `${API_ORIGIN}/api/admin/associations`).then((response) => response.json());
  const expectedAssociations = ['Ariels', 'Boroondara', 'MENA', 'Manningham', 'Whitehorse'];
  expect(new Set(seededAssociations.map((association: { name: string }) => association.name))).toEqual(new Set(expectedAssociations));
  expect(seededAssociations).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: 'MENA', primaryContactName: 'Morgan Chen', primaryContactEmail: 'contact.mena@example.test' }),
    expect.objectContaining({ name: 'Ariels', primaryContactName: 'Avery Taylor', primaryContactEmail: 'contact.ariels@example.test' }),
    expect.objectContaining({ name: 'Manningham', primaryContactName: 'Mackenzie Lee', primaryContactEmail: 'contact.manningham@example.test' }),
    expect.objectContaining({ name: 'Whitehorse', primaryContactName: 'Willow Ford', primaryContactEmail: 'contact.whitehorse@example.test' }),
    expect.objectContaining({ name: 'Boroondara', primaryContactName: 'Bailey Nguyen', primaryContactEmail: 'contact.boroondara@example.test' }),
  ]));
  const seededNames = seededRoster.registrations.map((player: { playerName: string }) => player.playerName);
  expect(new Set(seededNames).size).toBe(70);
  expect(seededNames).toContain('Arielle Ashford');
  expect(seededNames).toContain('Briar Ashford');
  expect(seededNames).toContain('Ada Ticket');
  expect(seededNames).not.toContain('Player1 Trial');
  expect(new Set(seededRoster.registrations.map((player: { memberAssociation: string }) => player.memberAssociation))).toEqual(new Set(expectedAssociations));
  const seededPlayers = seededRoster.registrations as Array<{ rank1Position: string; rank2Position: string | null; rank3Position: string | null; optInExtraPositions: boolean }>;
  expect(seededPlayers.every((player) => Boolean(player.rank1Position && player.rank2Position) &&
    new Set([player.rank1Position, player.rank2Position, player.rank3Position].filter(Boolean)).size === (player.rank3Position ? 3 : 2))).toBe(true);
  expect(seededPlayers.some((player) => player.rank3Position === null)).toBe(true);
  expect(seededPlayers.filter((player) => player.optInExtraPositions)).toHaveLength(7);
  for (const rank of ['rank1', 'rank2', 'rank3'] as const) {
    expect(new Set(Object.values(seededRoster.positionCounts[rank])).size).toBeGreaterThan(1);
  }
  await expectAccessible(page);
  await expect(page.getByRole('link', { name: 'Trials home' })).toHaveAttribute('href', '/');
  await expect(page.getByRole('navigation', { name: 'Staff and volunteer access' })).toHaveCount(0);
  await expectAccessible(page);
  const dayOf = await adminPatch(page, request, `${API_ORIGIN}/api/admin/events/${fixtures.mainEventId}`, eventDayPatch());
  expect(dayOf.status()).toBe(200);

  await page.getByRole('link', { name: 'E2E 15/U Ladies' }).click();
  await openEventTool(page, 'Event operations');
  await expect(page.getByText('Event status: open', { exact: true })).toBeVisible();
  await expectAccessible(page);
  page.on('dialog', (dialog) => dialog.accept());
  await page.getByLabel('Set or rotate check-in PIN').fill('482193');
  await page.getByRole('button', { name: /set or rotate pin/i }).click();
  await expect(page.getByText('PIN: Configured')).toBeVisible();
  await page.getByRole('button', { name: /close check-in/i }).click();
  await expect(page.getByText('Status: Closed')).toBeVisible();
  await expect(page.getByText('Registration: Closed', { exact: true })).toBeVisible();
  await openAdminSetup(page, 'Member associations');
  await expect(page.getByRole('heading', { name: 'Member associations' })).toBeVisible();
  const associationInputs = await page.locator('input').evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
  for (const contact of [
    'Morgan Chen', 'Avery Taylor', 'Mackenzie Lee', 'Willow Ford', 'Bailey Nguyen',
    'contact.mena@example.test', 'contact.ariels@example.test', 'contact.manningham@example.test',
    'contact.whitehorse@example.test', 'contact.boroondara@example.test',
  ]) expect(associationInputs).toContain(contact);
  await page.getByLabel('Association name').fill('Test Region Club');
  await page.getByLabel('Primary contact name (optional)').fill('Casey Contact');
  await page.getByLabel('Primary contact email (optional)').fill('casey-contact@example.test');
  await page.getByRole('button', { name: 'Add association' }).click();
  await expect(page.getByRole('heading', { name: 'Test Region Club — Active' })).toBeVisible();
  await expectAccessible(page);
  const adminNav = page.locator('nav[aria-label="Administration"]');
  await openAdminSetup(page, 'Bib colors');
  await expect(page.getByRole('heading', { name: 'Bib colors' })).toBeVisible();
  await expectAccessible(page);
  await openAdminSetup(page, 'Settings');
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Admin access' })).toBeVisible();
  await expect(page.getByText(new RegExp(`${fixtures.adminEmail} — Admin since`))).toBeVisible();
  await page.getByLabel('Committee member email').fill('committee@example.test');
  await page.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByText(/Invitation sent\. They can request their own sign-in links from Admin sign-in whenever they need one/)).toBeVisible();
  await expect(page.getByText(/committee@example\.test — Admin since/)).toBeVisible();
  const selfServiceRequest = await request.post(`${API_ORIGIN}/api/auth/request-link`, { data: { email: 'committee@example.test' } });
  expect(selfServiceRequest.status()).toBe(202);
  const invitedAdminOutbox = await request.get(`${CONTROL_ORIGIN}/__test/outbox?to=committee%40example.test`).then((response) => response.json());
  const invitedAdminEmail = invitedAdminOutbox.messages.filter((message: { subject: string }) => message.subject.includes('Sign in')).at(-1);
  const invitedAdminLink = invitedAdminEmail?.text.match(/https?:\/\/[^\s]+/)?.[0];
  expect(invitedAdminLink).toBeTruthy();
  const invitedAdminToken = new URLSearchParams(new URL(invitedAdminLink!).hash.slice(1)).get('token');
  const invitedAdminVerify = await request.post(`${API_ORIGIN}/api/auth/verify`, { data: { token: invitedAdminToken } });
  expect(invitedAdminVerify.status()).toBe(200);
  await expectAccessible(page);
  await adminNav.getByRole('link', { name: 'Club audit log', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Club audit log' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Event' })).toHaveValue('');
  await expect(page.getByRole('table', { name: 'Most recent attributable Admin and system actions' })).toBeVisible();
  await expectAccessible(page);
  await adminNav.getByRole('link', { name: 'Events', exact: true }).click();
  await page.getByRole('link', { name: 'E2E 15/U Ladies' }).click();
  await expect(page.getByLabel('Arrival time')).toHaveValue('08:30');
  await expect(page.getByLabel('Start time')).toHaveValue('09:00');
  await expect(page.getByLabel('Finish time')).toHaveValue('12:00');
  await expectAccessible(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await openEventTool(page, 'Roster and export');
  await expect(page.getByRole('heading', { name: 'Event roster' })).toBeVisible();
  await expect(page.getByText(/Arielle Ashford/)).toBeVisible();
  await expect(page.getByText('Scroll horizontally to view all roster details.')).toBeVisible();
  const rosterScrollHeight = await page.locator('.roster-page .table-scroll').evaluate((element) => element.getBoundingClientRect().height);
  expect(rosterScrollHeight).toBeLessThanOrEqual(844 * 0.65 + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectAccessible(page);
  await page.getByRole('link', { name: 'View changes' }).first().click();
  await expect(page.getByRole('heading', { name: 'Registration change history' })).toBeVisible();
  await expect(page.getByText('No recorded changes.')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('link', { name: 'Back to event roster' }).click();
  await expect(page.getByRole('heading', { name: 'Event roster' })).toBeVisible();
  await page.emulateMedia({ media: 'screen' });
  await page.getByRole('button', { name: 'Print roster' }).click();
  await expect(page.getByRole('button', { name: 'Print roster' })).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByText('TEST — not for operational use')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Registrations, payment status and trial-day attendance' })).toBeVisible();
  await page.emulateMedia({ media: 'screen' });
  await page.setViewportSize({ width: 1280, height: 900 });

  await openEventTool(page, 'Needs attention');
  await expect(page.getByRole('heading', { name: 'Needs attention' })).toBeVisible();
  await expect(page.getByText('Nothing needs attention.')).toBeVisible();
  await expectAccessible(page);

  await page.setViewportSize({ width: 390, height: 844 });
  await openEventTool(page, 'Event communications');
  await expect(page.getByText('Scroll horizontally to review all recipient details.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole('button', { name: 'Select visible eligible' }).click();
  await page.getByRole('button', { name: 'Continue to compose' }).click();
  await page.getByLabel('Subject').fill('Trial day update');
  await page.getByLabel('Message', { exact: true }).fill('Please arrive at the usual time.');
  await page.getByRole('button', { name: 'Preview recipients' }).click();
  await expect(page.getByText(/69 distinct email recipients will receive this message/i)).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Send now to 69' }).click();
  await expect(page.getByText('0 sent, 69 simulated, 0 failed.')).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('Admin searches a player history without exposing parent or payment details', async ({ page, request }) => {
  await signIn(page, request);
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
  await expectAccessible(page);
});

test('Parent magic link manages every registration linked to the guardian email', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/manage-registration');
  await expect(page.getByRole('heading', { name: 'Manage registrations' })).toBeVisible();
  await page.getByLabel('Parent or guardian email').fill('unknown@example.test');
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  const genericResponse = await page.getByRole('status').innerText();
  expect(genericResponse).toMatch(/if this email matches a registration/i);
  expect((await request.get(`${CONTROL_ORIGIN}/__test/outbox?to=unknown%40example.test`).then((response) => response.json())).messages).toHaveLength(0);

  await page.getByRole('button', { name: 'Use another email' }).click();
  await page.getByLabel('Parent or guardian email').fill('parent1@example.test');
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(page.getByRole('status')).toHaveText(genericResponse);
  await expect.poll(async () => {
    const outbox = await request.get(`${CONTROL_ORIGIN}/__test/outbox?to=parent1%40example.test`).then((response) => response.json());
    return outbox.messages.some((message: { subject: string }) => message.subject.includes('Sign in to manage'));
  }).toBe(true);
  const outbox = await request.get(`${CONTROL_ORIGIN}/__test/outbox?to=parent1%40example.test`).then((response) => response.json());
  const signInEmail = outbox.messages.find((message: { subject: string }) => message.subject.includes('Sign in to manage'));
  const link = signInEmail?.text.match(/https?:\/\/[^\s]+/)?.[0];
  expect(link).toBeTruthy();
  await page.goto(link!);
  await expect(page.getByRole('button', { name: 'Sign in and continue' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign in and continue' }).click();
  await expect(page.getByRole('heading', { name: 'Manage registrations' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Arielle Ashford · E2E 15/U Ladies' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Ada Ticket · E2E 15/U Ladies' })).toBeVisible();
  await expect(page.getByText('Briar Ashford · E2E 15/U Ladies')).toHaveCount(0);
  await expectAccessible(page);

  const editableSibling = page.locator('.parent-registration').nth(1);
  await editableSibling.getByLabel('Player first name').fill('Player One');
  await editableSibling.getByRole('button', { name: 'Save changes' }).click();
  await expect(editableSibling.getByRole('heading', { name: 'Player One Ashford · E2E 15/U Ladies' })).toBeVisible();

  await page.getByLabel('New email address').fill('family@example.test');
  await page.getByRole('button', { name: 'Send confirmation link' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Your current email remains active until you confirm' })).toBeVisible();
  const changeOutbox = await request.get(`${CONTROL_ORIGIN}/__test/outbox?to=family%40example.test`).then((response) => response.json());
  const changeEmail = changeOutbox.messages.find((message: { subject: string }) => message.subject.endsWith('Confirm your new Netball Trials email'));
  const changeLink = changeEmail?.text.match(/https?:\/\/[^\s]+/)?.[0];
  expect(changeLink).toBeTruthy();
  await page.goto(changeLink!);
  await expect(page.getByRole('button', { name: 'Confirm email change' })).toBeVisible();
  await page.getByRole('button', { name: 'Confirm email change' }).click();
  await expect(page.getByText('Registrations linked to family@example.test.')).toBeVisible();
  await expectAccessible(page);
});

test('Admin opens event-scoped check-in without a PIN', async ({ page, request }) => {
  await signIn(page, request);
  const eventDate = await adminPatch(page, request, `${API_ORIGIN}/api/admin/events/${fixtures.mainEventId}`, eventDayPatch());
  expect(eventDate.status()).toBe(200);
  await page.getByRole('link', { name: 'E2E 15/U Ladies' }).click();
  await expect(page.getByRole('heading', { name: 'Edit event' })).toBeVisible();
  await openEventTool(page, 'Event operations');
  await openEventTool(page, 'Admin check-in');
  await expect(page.getByRole('heading', { name: 'E2E 15/U Ladies' })).toBeVisible();
  await expect(page.getByText('Admin check-in', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Event operations' })).toHaveAttribute('href', `/admin/events/${fixtures.mainEventId}/operations`);
  await expect(page.getByRole('link', { name: 'Add day-of player' })).toHaveAttribute('href', `/admin/events/${fixtures.mainEventId}/day-of-registration`);
  await expect(page.getByLabel('Event PIN')).toHaveCount(0);
  await page.getByRole('link', { name: 'Look up by name instead' }).click();
  await page.getByLabel('Player name').fill('Arielle Ashford');
  await page.getByRole('button', { name: 'Check in' }).first().click();
  await expect(page.getByRole('status')).toHaveText(/Arielle Ashford, Number 70/);
});

test('Admin assists a family on a closed event day and parent verifies email before Checkout', async ({ page, request }) => {
  const externalRequests: string[] = [];
  page.on('request', (requestEvent) => {
    const url = new URL(requestEvent.url());
    if (['http:', 'https:'].includes(url.protocol) && !['localhost', '127.0.0.1'].includes(url.hostname)) externalRequests.push(requestEvent.url());
  });
  await signIn(page, request);
  const eventUrl = `${API_ORIGIN}/api/admin/events/${fixtures.mainEventId}`;
  const eventDate = await adminPatch(page, request, eventUrl, eventDayPatch());
  expect(eventDate.status()).toBe(200);
  const closedEvent = await adminPost(page, request, `${eventUrl}/close`, {});
  expect(closedEvent.status()).toBe(200);
  await page.getByRole('link', { name: 'E2E 15/U Ladies' }).click();
  await expect(page.getByRole('heading', { name: 'Edit event' })).toBeVisible();
  await openEventTool(page, 'Event operations');
  await page.getByRole('link', { name: 'Add day-of player' }).click();
  await expect(page.getByRole('heading', { name: 'E2E 15/U Ladies' })).toBeVisible();
  await page.getByLabel('Player first name').fill('Day-of');
  await page.getByLabel('Player last name').fill('Player');
  await page.getByLabel('Player date of birth').fill('2012-05-04');
  await page.getByLabel('Parent or guardian name').fill('Casey Parent');
  await page.getByLabel('Parent or guardian email').fill('dayofparent@example.test');
  await page.getByLabel('Parent or guardian mobile').fill('0400000000');
  await page.getByLabel('Member association').selectOption({ label: 'MENA' });
  await page.getByLabel('First position').selectOption('C');
  await page.locator('#parentAuthorityConfirmed').check();
  await page.getByLabel(/I confirm the player meets these eligibility requirements/).check();
  await page.getByRole('button', { name: 'Send next-step link' }).click();
  await expect(page.getByRole('heading', { name: 'Confirm your email' })).toBeVisible();
  await expect(page.getByText(/not complete until the email is verified and payment is confirmed/i)).toBeVisible();
  await expectAccessible(page);

  const outbox = await request.get(`${CONTROL_ORIGIN}/__test/outbox?to=dayofparent%40example.test`).then((response) => response.json());
  const verificationEmail = outbox.messages.find((message: { subject: string }) => message.subject.endsWith('Confirm your Netball Trials email'));
  const verificationLink = verificationEmail?.text.match(/https?:\/\/[^\s]+/)?.[0];
  expect(verificationLink).toBeTruthy();
  const parentPage = await page.context().newPage();
  await parentPage.goto(verificationLink!);
  await parentPage.getByRole('button', { name: 'Confirm email and continue' }).click();
  await expect(parentPage.getByRole('heading', { name: 'Manage registrations' })).toBeVisible();
  await parentPage.getByRole('button', { name: 'Continue to Checkout' }).click();
  await expect(parentPage.getByRole('heading', { name: 'Test payment simulation' })).toBeVisible();
  await expectAccessible(parentPage);
  await expect(parentPage.getByText(/no real payment will be taken/i)).toBeVisible();
  await parentPage.close();

  await page.goto(`/admin/events/${fixtures.mainEventId}/incomplete`);
  await expect(page.getByRole('heading', { name: 'Incomplete registrations' })).toBeVisible();
  const incompleteRow = page.getByRole('row', { name: /Day-of Player/ });
  await expect(incompleteRow).toContainText('Payment pending');
  await incompleteRow.getByRole('button', { name: 'Send payment reminder' }).click();
  await expect(page.getByRole('status')).toContainText('Payment reminder sent to dayofparent@example.test.');
  await expect(incompleteRow).toContainText('Reminder sent');
  await expectAccessible(page);

  const rosterResponse = await adminGet(page, request, `${eventUrl}/roster`);
  expect(rosterResponse.status()).toBe(200);
  const roster = await rosterResponse.json();
  expect(roster.registrations).toContainEqual(expect.objectContaining({ playerName: 'Day-of Player', status: 'PENDING', checkedInAt: null }));

  await page.goto(`/admin/events/${fixtures.mainEventId}/check-in`);
  await expect(page.getByRole('heading', { name: 'E2E 15/U Ladies' })).toBeVisible();
  await expect(page.getByText('69 of 70 arrived')).toBeVisible();
  await page.getByRole('link', { name: 'Look up by name instead' }).click();
  const lookupResponse = page.waitForResponse((response) => response.url().includes('/api/check-in/lookup?'));
  await page.getByLabel('Player name').fill('Day-of Player');
  expect(await (await lookupResponse).json()).toEqual([]);
  await expectAccessible(page);
  expect(externalRequests).toEqual([]);
});

test('volunteer uses manual fallback, sees name/number, live count and undo without parent contacts', async ({ page, request }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, request);
  const eventDate = await adminPatch(page, request, `${API_ORIGIN}/api/admin/events/${fixtures.mainEventId}`, eventDayPatch());
  expect(eventDate.status()).toBe(200);
  await page.goto(`/check-in?eventId=${encodeURIComponent(fixtures.mainEventId)}`);
  await expect(page.getByLabel('Event ID')).toHaveValue(fixtures.mainEventId);
  await page.getByLabel('Event PIN').fill('482193');
  await page.getByRole('button', { name: 'Start check-in' }).click();
  await expect(page.getByRole('heading', { name: 'E2E 15/U Ladies' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Trials home' })).toHaveAttribute('href', '/');
  await expect(page.getByRole('navigation', { name: 'Staff and volunteer access' })).toHaveCount(0);
  await expect(page.getByText('69 of 70 arrived')).toBeVisible();
  await expectAccessible(page);
  await expectSkipNavigation(page);
  await page.getByRole('link', { name: 'Look up by name instead' }).click();
  await page.getByLabel('Player name').fill('Arielle Ashford');
  await page.getByRole('button', { name: 'Check in' }).click();
  await expect(page.getByRole('status')).toHaveText(/Arielle Ashford, Number 70/);
  await expect(page.getByText('70 of 70 arrived')).toBeVisible();
  await expect(page.getByText(/parent1@example\.test/)).toHaveCount(0);
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Undo last check-in' }).click();
  await expect(page.getByText('69 of 70 arrived')).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('registration overview compares open events and links to Admin help', async ({ page, request }, testInfo) => {
  await signIn(page, request);
  await page.goto('/admin/registrations');
  await expect(page.getByRole('heading', { name: 'Registration overview' })).toBeVisible();
  const table = page.getByRole('table', { name: 'Open event registration totals' });
  await expect(table).toBeVisible();
  const eventRow = table.getByRole('row', { name: /E2E 15\/U Ladies/ });
  await expect(eventRow.getByRole('cell').nth(2)).toHaveText('70');
  await expect(eventRow.getByRole('cell').nth(5)).toHaveText('No comparison');
  await page.screenshot({ path: testInfo.outputPath('registration-overview-desktop.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const helpTipBounds = await page.locator('.registration-overview-page .help-tip > summary').boundingBox();
  expect(helpTipBounds?.width).toBeGreaterThanOrEqual(44);
  expect(helpTipBounds?.height).toBeGreaterThanOrEqual(44);
  await page.screenshot({ path: testInfo.outputPath('registration-overview-mobile.png'), fullPage: true });
  await expectAccessible(page);
  await page.getByRole('link', { name: 'Help', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Admin help' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Planning and printing' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectAccessible(page);
});

test('Admin can edit automatic email copy while the fixed reminder lead time stays at 24 hours', async ({ page, request }, testInfo) => {
  await signIn(page, request);
  await openAdminSetup(page, 'Settings');
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Admin access' })).toBeVisible();
  await expect(page.getByText(new RegExp(`${fixtures.adminEmail} — Admin since`))).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('automatic-email-settings-desktop.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectAccessible(page);
  await page.screenshot({ path: testInfo.outputPath('automatic-email-settings-mobile.png'), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByLabel('Reminder subject').fill('Reminder: {{eventName}} is coming up');
  await expect(page.getByLabel('Send reminder (hours before event start)')).toHaveValue('24');
  await expect(page.getByLabel('Send reminder (hours before event start)')).toHaveAttribute('readonly');
  await page.getByText('Preview with sample details').last().click();
  await expect(page.getByText('Reminder: Sample Trials is coming up')).toBeVisible();
  await page.getByRole('button', { name: 'Save automatic email settings' }).click();
  await expect(page.getByRole('status')).toContainText('Automatic email settings saved');
  const saved = await adminGet(page, request, `${API_ORIGIN}/api/admin/settings/automatic-email`).then((response) => response.json());
  expect(saved).toMatchObject({ reminderSubject: 'Reminder: {{eventName}} is coming up', reminderLeadHours: 24 });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: testInfo.outputPath('automatic-email-settings-mobile.png'), fullPage: true });
  await expectAccessible(page);
});

test('Full Game List supports the 390px viewport and accessible round editing', async ({ page, request }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, request);
  await page.getByRole('link', { name: 'E2E 15/U Ladies' }).click();
  await openEventTool(page, 'Plan rounds');
  await expect(page.getByText(/playing window 09:00–12:00/i)).toBeVisible();
  await page.getByRole('button', { name: 'Generate draft' }).click();
  await expect(page.getByRole('button', { name: 'Publish revision' })).toBeVisible();
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(workspace(page).getByRole('link', { name: 'Print selector sheets' })).toBeVisible();
  await page.getByRole('link', { name: 'Adjust event settings' }).click();
  await expect(page.getByRole('heading', { name: 'Edit event' })).toBeVisible();
  await openEventTool(page, 'Full Game List');
  await expect(page.getByRole('heading', { name: 'Full Game List' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Round 1' })).toBeVisible();
  const reviewDirectory = fileURLToPath(new URL('../../../.impeccable/review/full-game-list/', import.meta.url));
  await mkdir(reviewDirectory, { recursive: true });
  const reviewPage = await page.context().newPage();
  await reviewPage.setViewportSize({ width: 390, height: 844 });
  await reviewPage.goto(`/admin/events/${fixtures.mainEventId}/games`);
  await expect(reviewPage.getByRole('heading', { name: 'Round 1' })).toBeVisible();
  await reviewPage.evaluate(() => window.scrollTo(0, 0));
  expect(await reviewPage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await reviewPage.screenshot({ path: `${reviewDirectory}/mobile-viewport.png` });
  await reviewPage.screenshot({ path: `${reviewDirectory}/mobile.png`, fullPage: true });
  await expectAccessible(reviewPage);
  await reviewPage.getByRole('button', { name: 'Edit round 1' }).click();
  await expect(reviewPage.getByText('Use player and destination menus instead')).toBeVisible();
  await expect(reviewPage.getByLabel('Player to move')).toBeHidden();
  await reviewPage.getByText('Use player and destination menus instead').click();
  await expect(reviewPage.getByLabel('Player to move')).toBeVisible();
  await expect(reviewPage.getByLabel('Destination slot')).toBeVisible();
  expect(await reviewPage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await reviewPage.screenshot({ path: `${reviewDirectory}/editor-mobile.png`, fullPage: true });
  await expectAccessible(reviewPage);
  await openEventTool(reviewPage, 'Player Statistics');
  expect(await reviewPage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  expect(await reviewPage.locator('.player-statistics-table tbody tr').first().evaluate((element) => getComputedStyle(element).display)).toBe('grid');
  await expectAccessible(reviewPage);
  await openEventTool(reviewPage, 'Player Reference');
  expect(await reviewPage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const mobileReferenceSticky = await reviewPage.locator('.player-reference-table tbody tr').first().locator('th').evaluate((element) => getComputedStyle(element).position);
  expect(mobileReferenceSticky).toBe('sticky');
  await expectAccessible(reviewPage);
  await reviewPage.close();

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => window.scrollTo(0, 0));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1440);
  await page.screenshot({ path: `${reviewDirectory}/desktop.png`, fullPage: true });
  await expectAccessible(page);

  await openEventTool(page, 'Player Statistics');
  const statistics = page.getByRole('table', { name: 'Player Statistics' });
  await expect(statistics.getByRole('columnheader', { name: 'Position 1' })).toBeVisible();
  await statistics.getByRole('button', { name: 'Games', exact: true }).click();
  await expect(statistics.getByRole('columnheader', { name: 'Games', exact: true })).toHaveAttribute('aria-sort', 'ascending');
  await openEventTool(page, 'Player Reference');
  await page.setViewportSize({ width: 1920, height: 1080 });
  await expect(page.getByRole('button', { name: 'Print player reference / PDF' })).toBeVisible();
  const referenceMainWidth = await page.locator('.app-main').evaluate((element) => element.getBoundingClientRect().width);
  expect(referenceMainWidth).toBeGreaterThan(1800);
  await page.screenshot({ path: testInfo.outputPath('player-reference-wide.png'), fullPage: true });
  await expect(page.locator('.full-game-page--reference .full-game-layout')).toHaveCSS('grid-template-columns', /1888px/);
  const frozenPlayer = await page.locator('.player-reference-table tbody tr').first().locator('th').evaluate((element) => getComputedStyle(element).position);
  expect(frozenPlayer).toBe('sticky');
  await page.emulateMedia({ media: 'print' });
  const referencePdf = await page.pdf({ path: testInfo.outputPath('player-reference.pdf'), preferCSSPageSize: true, printBackground: true });
  expect(referencePdf.length).toBeGreaterThan(1000);
  await page.emulateMedia({ media: 'screen' });
  await openEventTool(page, 'Full Game List');

  const publishedBefore = await adminGet(page, request, `${API_ORIGIN}/api/admin/events/${fixtures.mainEventId}/plan?published=true`).then((response) => response.json());
  const leavers = publishedBefore.players.filter((player: { active: boolean; registrationId: string }) =>
    player.active && publishedBefore.slots.some((slot: { registrationId: string; round: number }) =>
      slot.registrationId === player.registrationId && slot.round >= 1,
    ),
  ).slice(0, 28);
  expect(leavers).toHaveLength(28);
  await page.setViewportSize({ width: 390, height: 844 });
  await openRosterChanges(page);
  await page.getByRole('button', { name: 'Remove early leaver' }).click();
  for (const player of leavers as Array<{ playerName: string }>) {
    await page.getByLabel(`Remove ${player.playerName} from round 1 onward`).check();
  }
  await page.getByRole('button', { name: 'Rebuild fixtures from round' }).click();
  await expect(page.getByRole('alert')).toContainText(/41 checked-in players cannot fill 3 courts \(need 42\)/i);
  const publishedAfter = await adminGet(page, request, `${API_ORIGIN}/api/admin/events/${fixtures.mainEventId}/plan?published=true`).then((response) => response.json());
  const latest = await adminGet(page, request, `${API_ORIGIN}/api/admin/events/${fixtures.mainEventId}/plan`).then((response) => response.json());
  expect(publishedAfter.id).toBe(publishedBefore.id);
  expect(latest.id).toBe(publishedBefore.id);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectAccessible(page);
});

test('Round handouts print one sheet per round and preview both orientations', async ({ page, request }, testInfo) => {
  await signIn(page, request);
  await page.getByRole('link', { name: 'E2E 15/U Ladies' }).click();
  await openEventTool(page, 'Plan rounds');
  await page.getByRole('button', { name: 'Generate draft' }).click();
  await page.getByRole('button', { name: 'Publish revision' }).click();
  let publishedRounds = 0;
  await expect.poll(async () => {
    const response = await adminGet(page, request, `${API_ORIGIN}/api/admin/events/${fixtures.mainEventId}/plan?published=true`);
    if (!response.ok()) return 0;
    publishedRounds = (await response.json()).rounds ?? 0;
    return publishedRounds;
  }).toBeGreaterThan(0);

  await openEventTool(page, 'Round handouts');
  await expect(page.getByRole('heading', { name: 'Round handouts' })).toBeVisible();
  const sheets = page.locator('.round-print-sheet');
  await expect(sheets).toHaveCount(publishedRounds);
  await expect(sheets.first().getByRole('heading', { name: 'Not playing this round' })).toBeVisible();
  await expect(sheets.first().getByRole('region', { name: 'Not playing this round' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Landscape' })).toBeChecked();
  await page.screenshot({ path: testInfo.outputPath('round-handouts-landscape.png'), fullPage: true });
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByText('TEST — not for operational use')).toBeVisible();
  const landscapePdf = await page.pdf({ preferCSSPageSize: true });
  await writeFile(testInfo.outputPath('round-handouts-landscape.pdf'), landscapePdf);
  const landscapePdfText = landscapePdf.toString('latin1');
  const landscapePages = [...landscapePdfText.matchAll(/\/Type\s*\/Page\b/g)];
  const landscapeBoxes = [...landscapePdfText.matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/g)];
  expect(landscapePages).toHaveLength(publishedRounds);
  expect(landscapeBoxes.length).toBeGreaterThan(0);
  expect(Number(landscapeBoxes[0]![1])).toBeGreaterThan(Number(landscapeBoxes[0]![2]));

  await page.emulateMedia({ media: 'screen' });
  await page.getByRole('radio', { name: 'Portrait' }).check();
  await expect(page.locator('.round-sheet-preview')).toHaveAttribute('data-orientation', 'portrait');
  await page.screenshot({ path: testInfo.outputPath('round-handouts-portrait.png'), fullPage: true });
  await expectAccessible(page);
  await page.emulateMedia({ media: 'print' });
  const portraitPdf = await page.pdf({ preferCSSPageSize: true });
  const portraitPdfText = portraitPdf.toString('latin1');
  const portraitPages = [...portraitPdfText.matchAll(/\/Type\s*\/Page\b/g)];
  const portraitBoxes = [...portraitPdfText.matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/g)];
  expect(portraitPages).toHaveLength(publishedRounds);
  expect(portraitBoxes.length).toBeGreaterThan(0);
  expect(Number(portraitBoxes[0]![2])).toBeGreaterThan(Number(portraitBoxes[0]![1]));
  await writeFile(testInfo.outputPath('round-handouts-portrait.pdf'), portraitPdf);
});

test('Admin manages a live plan safely after a late arrival and early leaver', async ({ page, request }) => {
  const externalRequests: string[] = [];
  page.on('request', (requestEvent) => {
    const url = new URL(requestEvent.url());
    if (['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol) && !['localhost', '127.0.0.1'].includes(url.hostname)) externalRequests.push(requestEvent.url());
  });
  await signIn(page, request);
  const eventDate = await adminPatch(page, request, `${API_ORIGIN}/api/admin/events/${fixtures.mainEventId}`, eventDayPatch());
  expect(eventDate.status()).toBe(200);
  await page.getByRole('link', { name: 'E2E 15/U Ladies' }).click();
  await openEventTool(page, 'Plan rounds');
  await page.getByRole('button', { name: 'Generate draft' }).click();
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(workspace(page).getByRole('link', { name: 'Print selector sheets' })).toBeVisible();

  const eventUrl = `${API_ORIGIN}/api/admin/events/${fixtures.mainEventId}`;
  const planUrl = `${eventUrl}/plan`;
  const publishedResponse = await adminGet(page, request, `${planUrl}?published=true`);
  expect(publishedResponse.status()).toBe(200);
  const originalPlan = await publishedResponse.json();
  const firstSlot = originalPlan.slots.find((slot: { round: number }) => slot.round === 1);
  expect(firstSlot).toBeTruthy();
  const playerOneId = firstSlot.registrationId;
  const playerOne = originalPlan.players.find((player: { registrationId: string }) => player.registrationId === playerOneId);
  const playerOneName = playerOne.playerName as string;
  const playerOneNumber = playerOne.bibNumber as number;
  const targetSlot = originalPlan.slots.find((slot: { round: number; court: number; position: string; team: number; registrationId: string }) =>
    slot.round === 1 && slot.court === firstSlot.court && slot.position === firstSlot.position && slot.team !== firstSlot.team);
  expect(firstSlot).toBeTruthy();
  expect(targetSlot).toBeTruthy();
  const keyFor = (slot: { round: number; court: number; position: string; team: number }) => `${slot.round}:${slot.court}:${slot.position}:${slot.team}`;
  const planRoundInput = (plan: { slots: Array<{ round: number; court: number; position: string; team: number; registrationId: string }> }, round: number) =>
    plan.slots.filter((slot) => slot.round === round).map(({ round: slotRound, court, position, team, registrationId }) => ({ round: slotRound, court, position, team, registrationId }));
  const performMove = async (round: number, registrationId: string, slot: { round: number; court: number; position: string; team: number }) => {
    await page.getByRole('button', { name: `Edit round ${round}` }).click();
    await page.getByText('Use player and destination menus instead').click();
    await page.getByLabel('Player to move').selectOption(registrationId);
    await page.getByLabel('Destination slot').selectOption(keyFor(slot));
    await page.getByRole('button', { name: 'Move or substitute' }).click();
  };

  await page.goto(`/admin/events/${fixtures.mainEventId}/games`);
  await expect(page.getByRole('heading', { name: 'Full Game List' })).toBeVisible();
  await expectAccessible(page);
  for (const color of ['White', 'Black', 'Grey', 'Orange']) await expect(page.getByText(color).first()).toBeVisible();

  await page.getByRole('button', { name: 'Edit round 1' }).click();
  const dragSource = page.getByRole('button', { name: `Move ${playerOneName}, Number ${playerOneNumber}` });
  const dragTarget = page.locator(`[data-game-slot-key="${keyFor(targetSlot)}"]`);
  await dragSource.scrollIntoViewIfNeeded();
  await dragTarget.scrollIntoViewIfNeeded();
  const sourceBounds = await dragSource.boundingBox();
  const targetBounds = await dragTarget.boundingBox();
  expect(sourceBounds).not.toBeNull();
  expect(targetBounds).not.toBeNull();
  await page.mouse.move(sourceBounds!.x + sourceBounds!.width / 2, sourceBounds!.y + sourceBounds!.height / 2);
  await page.mouse.down();
  await page.mouse.move(targetBounds!.x + targetBounds!.width / 2, targetBounds!.y + targetBounds!.height / 2, { steps: 8 });
  await page.mouse.up();
  const sourceAfterMove = page.locator(`[data-game-slot-key="${keyFor(firstSlot)}"] .game-player-drag`);
  await expect(sourceAfterMove).toHaveCount(1);
  await expect(sourceAfterMove).not.toContainText(playerOneName);
  await expect(dragTarget.getByRole('button', { name: `Move ${playerOneName}, Number ${playerOneNumber}` })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel changes' }).click();
  const afterCancel = await adminGet(page, request, `${planUrl}?published=true`).then((response) => response.json());
  expect(afterCancel.id).toBe(originalPlan.id);

  await performMove(1, playerOneId, targetSlot);
  await page.getByRole('button', { name: 'Save round 1' }).click();
  const saveAnyway = page.getByRole('button', { name: 'Save anyway' });
  await expect.poll(async () => (await saveAnyway.isVisible()) || (await page.getByText('Revision 2 is now active.').isVisible())).toBe(true);
  if (await saveAnyway.isVisible()) await saveAnyway.click();
  await expect(page.getByText('Revision 2 is now active.')).toBeVisible();
  const afterSwap = await adminGet(page, request, `${planUrl}?published=true`).then((response) => response.json());
  expect(afterSwap.id).not.toBe(originalPlan.id);
  expect(afterSwap.slots.find((slot: { round: number; court: number; position: string; team: number }) => keyFor(slot) === keyFor(firstSlot)).registrationId).toBe(targetSlot.registrationId);
  expect(afterSwap.slots.find((slot: { round: number; court: number; position: string; team: number }) => keyFor(slot) === keyFor(targetSlot)).registrationId).toBe(playerOneId);

  const oldRevision = await adminGet(page, request, `${planUrl}/revisions/${originalPlan.id}`);
  expect(oldRevision.status()).toBe(200);
  expect((await oldRevision.json()).slots).toEqual(originalPlan.slots);
  const invalidSlots = planRoundInput(afterSwap, 1);
  invalidSlots[1]!.registrationId = invalidSlots[0]!.registrationId;
  const invalid = await adminPost(page, request, `${planUrl}/rounds/1/manual`, {
    sourcePlanId: afterSwap.id, slots: invalidSlots, overrideWarnings: true,
  });
  expect(invalid.status()).toBe(422);
  const stale = await adminPost(page, request, `${planUrl}/rounds/1/manual`, {
    sourcePlanId: originalPlan.id, slots: planRoundInput(originalPlan, 1), overrideWarnings: true,
  });
  expect(stale.status()).toBe(409);
  expect((await adminGet(page, request, `${planUrl}?published=true`).then((response) => response.json())).id).toBe(afterSwap.id);

  await page.getByRole('button', { name: 'Revision history' }).click();
  await page.getByRole('button', { name: 'View revision 1' }).click();
  await expect(page.getByText('Viewing revision 1 — read-only')).toBeVisible();
  await page.getByRole('button', { name: 'Return to active revision' }).click();
  await expect(page.getByText('Active revision 2')).toBeVisible();

  const parentEmail = 'late-parent@example.test';
  await page.goto(`/admin/events/${fixtures.mainEventId}/day-of-registration`);
  await page.getByLabel('Player first name').fill('Late Arrival');
  await page.getByLabel('Player last name').fill('Trial');
  await page.getByLabel('Player date of birth').fill('2012-05-04');
  await page.getByLabel('Parent or guardian name').fill('Late Parent');
  await page.getByLabel('Parent or guardian email').fill(parentEmail);
  await page.getByLabel('Parent or guardian mobile').fill('0400000001');
  await page.getByLabel('Member association').selectOption({ label: 'MENA' });
  await page.getByLabel('First position').selectOption('GS');
  await page.locator('#parentAuthorityConfirmed').check();
  await page.getByLabel(/I confirm the player meets these eligibility requirements/).check();
  await page.getByRole('button', { name: 'Send next-step link' }).click();
  await expect(page.getByRole('heading', { name: 'Confirm your email' })).toBeVisible();
  const verificationOutbox = await request.get(`${CONTROL_ORIGIN}/__test/outbox?to=${encodeURIComponent(parentEmail)}`).then((response) => response.json());
  const verification = verificationOutbox.messages.find((message: { subject: string }) => message.subject.endsWith('Confirm your Netball Trials email'));
  const verificationLink = verification?.text.match(/https?:\/\/[^\s]+/)?.[0];
  expect(verificationLink).toBeTruthy();
  await page.goto(verificationLink!);
  await page.getByRole('button', { name: 'Confirm email and continue' }).click();
  await expect(page.getByRole('heading', { name: 'Manage registrations' })).toBeVisible();
  const checkoutResponse = page.waitForResponse((candidate) => candidate.request().method() === 'POST' && /\/api\/parent\/registrations\/[^/]+\/checkout$/.test(new URL(candidate.url()).pathname));
  await page.getByRole('button', { name: 'Continue to Checkout' }).click();
  const sessionId = (await (await checkoutResponse).json()).simulationToken as string;
  expect(sessionId).toBeTruthy();
  const pendingRoster = await adminGet(page, request, `${eventUrl}/roster`).then((response) => response.json());
  const lateRegistration = pendingRoster.registrations.find((registration: { playerName: string }) => registration.playerName === 'Late Arrival Trial');
  expect(lateRegistration).toMatchObject({ status: 'PENDING', bibNumber: null, checkedInAt: null });
  const pendingGameRoster = await adminGet(page, request, `${eventUrl}/game-roster`).then((response) => response.json());
  expect(pendingGameRoster.some((player: { registrationId: string }) => player.registrationId === lateRegistration.id)).toBe(false);
  await page.goto(`/admin/events/${fixtures.mainEventId}/games`);
  await expect(page.getByText('Late Arrival Trial')).toHaveCount(0);

  const payment = await request.post(`${API_ORIGIN}/api/webhooks/stripe`, {
    headers: { 'stripe-signature': 'ok' },
    data: {
      kind: 'checkout_completed', stripeEventId: 'e2e-late-arrival-payment', registrationId: lateRegistration.id,
      sessionId, amountCents: 3500, currency: 'aud', paymentStatus: 'paid', paymentIntentId: 'pi_e2e_late_arrival',
    },
  });
  expect(payment.status()).toBe(200);
  expect((await payment.json()).status).toBe('ok');
  const paidRoster = await adminGet(page, request, `${eventUrl}/roster`).then((response) => response.json());
  expect(paidRoster.registrations.find((registration: { id: string }) => registration.id === lateRegistration.id)).toMatchObject({ status: 'PAID', bibNumber: null, checkedInAt: null });
  const paidGameRoster = await adminGet(page, request, `${eventUrl}/game-roster`).then((response) => response.json());
  expect(paidGameRoster.some((player: { registrationId: string }) => player.registrationId === lateRegistration.id)).toBe(false);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Full Game List' })).toBeVisible();
  await expect(page.getByText('Late Arrival Trial')).toHaveCount(0);

  await page.goto(`/admin/events/${fixtures.mainEventId}/operations`);
  await openEventTool(page, 'Admin check-in');
  await page.getByRole('link', { name: 'Look up by name instead' }).click();
  await page.getByLabel('Player name').fill('Late Arrival Trial');
  await page.getByRole('button', { name: 'Check in' }).click();
  await expect(page.getByText(/Late Arrival Trial, Number 70/)).toBeVisible();
  const checkedInRoster = await adminGet(page, request, `${eventUrl}/roster`).then((response) => response.json());
  expect(checkedInRoster.registrations.find((registration: { id: string }) => registration.id === lateRegistration.id)).toMatchObject({ status: 'PAID', bibNumber: 70 });
  const checkedInGameRoster = await adminGet(page, request, `${eventUrl}/game-roster`).then((response) => response.json());
  expect(checkedInGameRoster).toContainEqual(expect.objectContaining({ registrationId: lateRegistration.id, playerName: 'Late Arrival Trial', bibNumber: 70 }));

  await page.goto(`/admin/events/${fixtures.mainEventId}/games`);
  await expect(page.getByText('Late Arrival Trial')).toBeVisible();
  const beforeSubstitution = await adminGet(page, request, `${planUrl}?published=true`).then((response) => response.json());
  const lateTarget = beforeSubstitution.slots.find((slot: { round: number; position: string; registrationId: string }) => slot.round === 2 && slot.position !== 'GS' && slot.registrationId !== playerOneId);
  expect(lateTarget).toBeTruthy();
  await performMove(2, lateRegistration.id, lateTarget);
  await page.getByRole('button', { name: 'Save round 2' }).click();
  await expect(page.getByRole('alert')).toContainText('Late Arrival Trial is not opted in to');
  await page.getByRole('button', { name: 'Save anyway' }).click();
  await expect(page.getByText('Revision 3 is now active.')).toBeVisible();
  const beforeRebuild = await adminGet(page, request, `${planUrl}?published=true`).then((response) => response.json());
  const playerOneBefore = (await adminGet(page, request, `${eventUrl}/roster`).then((response) => response.json())).registrations.find((registration: { id: string }) => registration.id === playerOneId);

  await openRosterChanges(page);
  await page.getByRole('button', { name: 'Remove early leaver' }).click();
  await page.getByLabel('Remove future assignments from round').selectOption('2');
  await page.getByLabel(`Remove ${playerOneName} from round 2 onward`).check();
  await page.getByRole('button', { name: 'Rebuild fixtures from round' }).click();
  await expect(page.getByText('Draft revision 4 is ready for review.')).toBeVisible();
  const activeDuringDraft = await adminGet(page, request, `${planUrl}?published=true`).then((response) => response.json());
  const draft = await adminGet(page, request, planUrl).then((response) => response.json());
  expect(activeDuringDraft.id).toBe(beforeRebuild.id);
  expect(draft.status).toBe('DRAFT');
  const roundOneSignature = (plan: { slots: Array<{ round: number; court: number; position: string; team: number; registrationId: string }> }) =>
    plan.slots.filter((slot) => slot.round === 1).map((slot) => `${slot.court}:${slot.position}:${slot.team}:${slot.registrationId}`).sort();
  expect(roundOneSignature(draft)).toEqual(roundOneSignature(beforeRebuild));
  expect(draft.slots.some((slot: { round: number; registrationId: string }) => slot.round === 2 && slot.registrationId === playerOneId)).toBe(false);
  await page.getByRole('link', { name: 'Review draft in Plan Rounds' }).click();
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(page.locator('p').filter({ hasText: /^Published revision 4/ })).toBeVisible();

  const finalPlan = await adminGet(page, request, `${planUrl}?published=true`).then((response) => response.json());
  expect(finalPlan.id).toBe(draft.id);
  expect(finalPlan.players.find((player: { registrationId: string }) => player.registrationId === playerOneId)?.active).toBe(false);
  expect(finalPlan.slots.some((slot: { round: number; registrationId: string }) => slot.round === 1 && slot.registrationId === playerOneId)).toBe(true);
  expect(finalPlan.slots.some((slot: { round: number; registrationId: string }) => slot.round >= 2 && slot.registrationId === playerOneId)).toBe(false);
  const playerOneAfter = (await adminGet(page, request, `${eventUrl}/roster`).then((response) => response.json())).registrations.find((registration: { id: string }) => registration.id === playerOneId);
  expect(playerOneAfter).toMatchObject({ status: 'PAID', bibNumber: playerOneNumber, checkedInAt: playerOneBefore.checkedInAt });
  expect((await adminGet(page, request, `${planUrl}/revisions/${originalPlan.id}`).then((response) => response.json())).slots).toEqual(originalPlan.slots);
  expect((await adminGet(page, request, `${planUrl}/revisions/${beforeRebuild.id}`).then((response) => response.json())).slots).toEqual(beforeRebuild.slots);

  await page.goto(`/admin/events/${fixtures.mainEventId}/games`);
  const reportRoster = JSON.stringify(await adminGet(page, request, `${eventUrl}/game-roster`).then((response) => response.json()));
  expect(reportRoster).not.toMatch(/parentEmail|parentName|amountCents|paymentIntentId|checkoutSessionId/i);
  expect(JSON.stringify(finalPlan)).not.toMatch(/parentEmail|parentName|parentMobile|amountCents|paymentIntentId|checkoutSessionId/i);
  await openEventTool(page, 'Player Statistics');
  await expect(page.getByRole('heading', { name: 'Player Statistics', level: 1 })).toBeVisible();
  const statistics = page.getByRole('table', { name: 'Player Statistics' });
  await expect(statistics).toBeVisible();
  const statisticsSearch = page.getByLabel('Find player or Number');
  await statisticsSearch.fill(playerOneName);
  const earlyStats = statistics.getByRole('row', { name: new RegExp(playerOneName) });
  expect((await earlyStats.getByRole('cell').allTextContents()).slice(0, 2)).toEqual([String(playerOneNumber), '1']);
  const lateGameCount = finalPlan.slots.filter((slot: { registrationId: string }) => slot.registrationId === lateRegistration.id).length;
  expect(lateGameCount).toBeGreaterThan(0);
  await statisticsSearch.fill('Late Arrival Trial');
  const lateStats = statistics.getByRole('row', { name: /Late Arrival Trial/ });
  expect((await lateStats.getByRole('cell').allTextContents()).slice(0, 2)).toEqual(['70', String(lateGameCount)]);
  await statisticsSearch.fill('');
  expect(await statistics.innerText()).not.toMatch(/late-parent@example\.test|parent\d+@example\.test|amount|payment/i);
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await expectAccessible(page);
  }

  await openEventTool(page, 'Player Reference');
  await expect(page.getByRole('heading', { name: 'Player Reference', level: 1 })).toBeVisible();
  const reference = page.getByRole('table', { name: 'Player Reference' });
  await expect(reference).toBeVisible();
  const referenceSearch = page.getByLabel('Find player or Number');
  await referenceSearch.fill(playerOneName);
  const earlyReference = await reference.getByRole('row', { name: new RegExp(playerOneName) }).getByRole('cell').allTextContents();
  await referenceSearch.fill('Late Arrival Trial');
  const lateReference = await reference.getByRole('row', { name: /Late Arrival Trial/ }).getByRole('cell').allTextContents();
  await referenceSearch.fill('');
  expect(earlyReference[0]).toBe(String(playerOneNumber));
  expect(earlyReference.slice(2)).toEqual(Array.from({ length: finalPlan.rounds - 1 }, () => 'Not playing'));
  expect(lateReference[0]).toBe('70');
  expect(lateReference[1]).toBe('Not playing');
  const lateAssignments = lateReference.slice(2).filter((cell: string) => cell !== 'Not playing');
  expect(lateAssignments.length).toBeGreaterThan(0);
  expect(lateAssignments.every((cell: string) => /Court \d, .* — (White|Black|Grey|Orange)/.test(cell))).toBe(true);
  for (const color of ['White', 'Black', 'Grey', 'Orange']) await expect(reference).toContainText(color);
  expect(await reference.innerText()).not.toMatch(/late-parent@example\.test|parent\d+@example\.test|amount|payment/i);
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await expectAccessible(page);
  }
  expect(externalRequests).toEqual([]);
});

test('planner previews, publishes, regenerates without changing the prefix, and prints landscape sheets', async ({ page, request }) => {
  await signIn(page, request);
  await page.getByRole('link', { name: 'E2E 15/U Ladies' }).click();
  await openEventTool(page, 'Plan rounds');
  await expect(page.getByText(/69 checked-in players/i)).toBeVisible();
  await expect(page.getByText(/minimum round lower bound: \d+/i)).toBeVisible();
  for (const viewport of [{ width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1280, height: 900 }]) {
    await page.setViewportSize(viewport);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
  }
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Generate draft' }).click();
  await expect(page.locator('table caption', { hasText: 'schedule preview' })).toBeVisible();
  const generatedPlan = await adminGet(page, request, `${API_ORIGIN}/api/admin/events/${fixtures.mainEventId}/plan`).then((response) => response.json());
  expect(generatedPlan.slots).toHaveLength(generatedPlan.rounds * 42);
  await expect(page.locator('table.schedule-preview tbody tr')).toHaveCount(generatedPlan.slots.length);
  await expect(workspace(page).getByRole('link', { name: 'Print selector sheets' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(workspace(page).getByRole('link', { name: 'Print selector sheets' })).toBeVisible();

  const publishedBeforeResponse = await adminGet(page, request, `${API_ORIGIN}/api/admin/events/${fixtures.mainEventId}/plan?published=true`);
  expect(publishedBeforeResponse.status()).toBe(200);
  const publishedBefore = await publishedBeforeResponse.json();
  await page.getByLabel('Regenerate from round').fill('2');
  await page.getByRole('button', { name: 'Regenerate suffix' }).click();
  await expect(page.getByText(/Draft revision 2/)).toBeVisible();
  const draftResponse = await adminGet(page, request, `${API_ORIGIN}/api/admin/events/${fixtures.mainEventId}/plan`);
  expect(draftResponse.status()).toBe(200);
  const draft = await draftResponse.json();
  const prefix = (plan: { slots: Array<{ round: number; court: number; position: string; team: number; registrationId: string }> }) =>
    plan.slots.filter((slot) => slot.round === 1).map(({ round, court, position, team, registrationId }) => ({ round, court, position, team, registrationId })).sort((a, b) => `${a.court}:${a.position}:${a.team}`.localeCompare(`${b.court}:${b.position}:${b.team}`));
  expect(prefix(draft)).toEqual(prefix(publishedBefore));
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(page.getByText(/Published revision 2/)).toBeVisible();
  const publishedAfterResponse = await adminGet(page, request, `${API_ORIGIN}/api/admin/events/${fixtures.mainEventId}/plan?published=true`);
  expect(publishedAfterResponse.status()).toBe(200);
  const publishedAfter = await publishedAfterResponse.json();
  await workspace(page).getByRole('link', { name: 'Print selector sheets' }).click();
  await expect(page.locator('.sheet-preview .sheet')).toHaveCount(publishedAfter.rounds * 3);
  await expect(page.getByRole('button', { name: 'Print selector sheets' })).toBeVisible();
  const selectorText = await page.locator('.sheet-preview').textContent() ?? '';
  for (const value of ['Team A', 'Team B', 'White', 'Black', 'Grey', 'Orange', 'Number', 'Choices', 'Rating', 'Notes/Feedback']) expect(selectorText).toContain(value);
  const firstSheetSlot = publishedBefore.slots.find((slot: { round: number; court: number }) => slot.round === 1 && slot.court === 1);
  const firstSheetPlayer = publishedBefore.players.find((player: { registrationId: string }) => player.registrationId === firstSheetSlot.registrationId);
  const expectedChoices = [firstSheetPlayer.rank1Position, firstSheetPlayer.rank2Position, firstSheetPlayer.rank3Position].filter(Boolean).join(', ');
  const playerChoice = page.locator('.sheet-preview .sheet').locator('tr').filter({ hasText: firstSheetPlayer.playerName }).first().locator('td').nth(2);
  await expect(playerChoice).toHaveText(expectedChoices);
  expect(selectorText).not.toMatch(/parent\d+@example\.test|amountCents|paymentIntentId/);
  await expectAccessible(page);

  await page.emulateMedia({ media: 'print' });
  expect(await page.locator('.selector-print__color-swatch').first().evaluate((element) => getComputedStyle(element).printColorAdjust)).toBe('exact');
  expect(await page.locator('.app-header').evaluate((element) => getComputedStyle(element).visibility)).toBe('hidden');
  expect(await page.locator('.sheets-page > header').evaluate((element) => getComputedStyle(element).display)).toBe('none');
  const selectorPdf = await page.pdf({ path: '/tmp/netball-e2e-selector-sheets.pdf', preferCSSPageSize: true, printBackground: true, displayHeaderFooter: false });
  const selectorPdfText = Buffer.from(selectorPdf).toString('latin1');
  expect(selectorPdfText.match(/\/Type\s*\/Page\b/g) ?? []).toHaveLength(publishedAfter.rounds * 3);
  const selectorMediaBox = selectorPdfText.match(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/);
  expect(selectorMediaBox).not.toBeNull();
  expect(Number(selectorMediaBox?.[1])).toBeCloseTo(842, 0);
  expect(Number(selectorMediaBox?.[2])).toBeCloseTo(595, 0);

  await page.emulateMedia({ media: 'screen' });
  await page.getByRole('link', { name: 'Download Blank Sheet' }).click();
  await expect(page.getByRole('heading', { name: 'Blank game sheet' })).toBeVisible();
  await expect(page.locator('.sheet-preview .sheet')).toHaveCount(1);
  const blankText = await page.locator('.sheet-preview').innerText();
  for (const value of ['E2E 15/U Ladies', '2027-09-12', 'Round:', 'Court:', 'Team A color:', 'Team B color:', 'GS', 'GA', 'WA', 'C', 'WD', 'GD', 'GK', 'Number', 'Player', 'Rating', 'Notes/Feedback']) expect(blankText).toContain(value);
  expect(blankText).not.toMatch(/parent\d+@example\.test|amountCents|paymentIntentId/);
  expect(await page.locator('.sheet-preview .sheet').count()).toBe(1);
  await expect(page.getByRole('link', { name: 'Back to selector sheets' })).toHaveAttribute('href', `/admin/events/${fixtures.mainEventId}/sheets`);
  await expect(page.getByRole('button', { name: 'Print blank game sheet' })).toBeVisible();
  await expectAccessible(page);

  await page.emulateMedia({ media: 'print' });
  expect(await page.locator('.app-header').evaluate((element) => getComputedStyle(element).visibility)).toBe('hidden');
  expect(await page.locator('.sheets-page > header').evaluate((element) => getComputedStyle(element).display)).toBe('none');
  const blankPdf = await page.pdf({ path: '/tmp/netball-e2e-blank-game-sheet.pdf', preferCSSPageSize: true, printBackground: true, displayHeaderFooter: false });
  const blankPdfText = Buffer.from(blankPdf).toString('latin1');
  expect(blankPdfText.match(/\/Type\s*\/Page\b/g) ?? []).toHaveLength(1);
  const blankMediaBox = blankPdfText.match(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/);
  expect(blankMediaBox).not.toBeNull();
  expect(Number(blankMediaBox?.[1])).toBeCloseTo(842, 0);
  expect(Number(blankMediaBox?.[2])).toBeCloseTo(595, 0);
});
