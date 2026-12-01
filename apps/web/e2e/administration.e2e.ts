import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import * as h from './helpers';

test.beforeEach(async ({ request }) => h.resetE2eFixtures(request));

test('admin logs in, controls events, exports roster, reviews and messages', async ({ page, request }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  const unauthorized = await request.get(`${h.API_ORIGIN}/api/admin/events/${h.fixtures.mainEventId}/roster`);
  const unauthorizedExport = await request.post(`${h.API_ORIGIN}/api/admin/events/${h.fixtures.mainEventId}/roster/print`);
  expect(unauthorized.status()).toBe(401);
  expect(unauthorizedExport.status()).toBe(401);
  await h.signIn(page, request);
  const trial = await h.adminGet(page, request, `${h.API_ORIGIN}/api/admin/events/${h.fixtures.mainEventId}`).then((response) => response.json());
  expect(trial).toMatchObject({ competitionYear: 2027, courts: 3, rank1Min: 2, rank2Min: 1, rank3Min: 0 });
  const seededRoster = await h.adminGet(page, request, `${h.API_ORIGIN}/api/admin/events/${h.fixtures.mainEventId}/roster`).then((response) => response.json());
  expect(seededRoster.registrations).toHaveLength(70);
  const seededAssociations = await h.adminGet(page, request, `${h.API_ORIGIN}/api/admin/associations`).then((response) => response.json());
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
  await h.expectAccessible(page);
  await expect(page.getByRole('link', { name: 'Trials home' })).toHaveAttribute('href', '/');
  await expect(page.getByRole('navigation', { name: 'Staff and volunteer access' })).toHaveCount(0);
  await h.expectAccessible(page);
  const dayOf = await h.adminPatch(page, request, `${h.API_ORIGIN}/api/admin/events/${h.fixtures.mainEventId}`, h.eventDayPatch());
  expect(dayOf.status()).toBe(200);

  await page.getByRole('link', { name: 'E2E 15/U Ladies' }).click();
  await h.openEventTool(page, 'Event operations');
  await expect(page.getByText('Event status: open', { exact: true })).toBeVisible();
  await h.expectAccessible(page);
  page.on('dialog', (dialog) => dialog.accept());
  await page.getByLabel('Set or rotate check-in PIN').fill('482193');
  await page.getByRole('button', { name: /set or rotate pin/i }).click();
  await expect(page.getByText('PIN: Configured')).toBeVisible();
  await page.getByRole('button', { name: /close check-in/i }).click();
  await expect(page.getByText('Status: Closed')).toBeVisible();
  await expect(page.getByText('Registration: Closed', { exact: true })).toBeVisible();
  await h.openAdminSetup(page, 'Member associations');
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
  await h.expectAccessible(page);
  const adminNav = page.locator('nav[aria-label="Administration"]');
  await h.openAdminSetup(page, 'Bib colors');
  await expect(page.getByRole('heading', { name: 'Bib colors' })).toBeVisible();
  await h.expectAccessible(page);
  await h.openAdminSetup(page, 'Settings');
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Admin access' })).toBeVisible();
  await expect(page.getByText(new RegExp(`${h.fixtures.adminEmail} — Admin since`))).toBeVisible();
  await page.getByLabel('Committee member email').fill('committee@example.test');
  await page.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByText(/Invitation sent\. They can request their own sign-in links from Admin sign-in whenever they need one/)).toBeVisible();
  await expect(page.getByText(/committee@example\.test — Admin since/)).toBeVisible();
  const selfServiceRequest = await request.post(`${h.API_ORIGIN}/api/auth/request-link`, { data: { email: 'committee@example.test' } });
  expect(selfServiceRequest.status()).toBe(202);
  const invitedAdminOutbox = await request.get(`${h.CONTROL_ORIGIN}/__test/outbox?to=committee%40example.test`).then((response) => response.json());
  const invitedAdminEmail = invitedAdminOutbox.messages.filter((message: { subject: string }) => message.subject.includes('Sign in')).at(-1);
  const invitedAdminLink = invitedAdminEmail?.text.match(/https?:\/\/[^\s]+/)?.[0];
  expect(invitedAdminLink).toBeTruthy();
  const invitedAdminToken = new URLSearchParams(new URL(invitedAdminLink!).hash.slice(1)).get('token');
  const invitedAdminVerify = await request.post(`${h.API_ORIGIN}/api/auth/verify`, { data: { token: invitedAdminToken } });
  expect(invitedAdminVerify.status()).toBe(200);
  await h.expectAccessible(page);
  await adminNav.getByRole('link', { name: 'Club audit log', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Club audit log' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Event' })).toHaveValue('');
  await expect(page.getByRole('table', { name: 'Most recent attributable Admin and system actions' })).toBeVisible();
  await h.expectAccessible(page);
  await adminNav.getByRole('link', { name: 'Events', exact: true }).click();
  await page.getByRole('link', { name: 'E2E 15/U Ladies' }).click();
  await expect(page.getByLabel('Arrival time')).toHaveValue('08:30');
  await expect(page.getByLabel('Start time')).toHaveValue('09:00');
  await expect(page.getByLabel('Finish time')).toHaveValue('12:00');
  await h.expectAccessible(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await h.openEventTool(page, 'Roster and export');
  await expect(page.getByRole('heading', { name: 'Event roster' })).toBeVisible();
  await expect(page.getByText(/Arielle Ashford/)).toBeVisible();
  await expect(page.getByText('Scroll horizontally to view all roster details.')).toBeVisible();
  const rosterScrollHeight = await page.locator('.roster-page .table-scroll').evaluate((element) => element.getBoundingClientRect().height);
  expect(rosterScrollHeight).toBeLessThanOrEqual(844 * 0.65 + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await h.expectAccessible(page);
  await page.getByRole('link', { name: 'View changes' }).first().click();
  await expect(page.getByRole('heading', { name: 'Registration change history' })).toBeVisible();
  await expect(page.getByText('No recorded changes.')).toBeVisible();
  await h.expectAccessible(page);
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

  await h.openEventTool(page, 'Needs attention');
  await expect(page.getByRole('heading', { name: 'Needs attention' })).toBeVisible();
  await expect(page.getByText('Nothing needs attention.')).toBeVisible();
  await h.expectAccessible(page);

  await page.setViewportSize({ width: 390, height: 844 });
  await h.openEventTool(page, 'Event communications');
  await expect(page.getByText('Scroll horizontally to review all recipient details.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole('button', { name: 'Select visible eligible' }).click();
  await page.getByRole('button', { name: 'Continue to compose' }).click();
  await page.getByLabel('Subject').fill('Trial day update');
  await page.getByLabel('Message', { exact: true }).fill('Please arrive at the usual time.');
  await page.getByRole('button', { name: 'Preview recipients' }).click();
  await expect(page.getByText(/69 distinct email recipients will receive this message/i)).toBeVisible();
  await h.expectAccessible(page);
  await page.getByRole('button', { name: 'Send now to 69' }).click();
  await expect(page.getByText('0 sent, 69 simulated, 0 failed.')).toBeVisible();
  expect(pageErrors).toEqual([]);
});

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

test('Parent magic link manages every registration linked to the guardian email', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/manage-registration');
  await expect(page.getByRole('heading', { name: 'Manage registrations' })).toBeVisible();
  await page.getByLabel('Parent or guardian email').fill('unknown@example.test');
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  const genericResponse = await page.getByRole('status').innerText();
  expect(genericResponse).toMatch(/if this email matches a registration/i);
  expect((await request.get(`${h.CONTROL_ORIGIN}/__test/outbox?to=unknown%40example.test`).then((response) => response.json())).messages).toHaveLength(0);

  await page.getByRole('button', { name: 'Use another email' }).click();
  await page.getByLabel('Parent or guardian email').fill('parent1@example.test');
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(page.getByRole('status')).toHaveText(genericResponse);
  await expect.poll(async () => {
    const outbox = await request.get(`${h.CONTROL_ORIGIN}/__test/outbox?to=parent1%40example.test`).then((response) => response.json());
    return outbox.messages.some((message: { subject: string }) => message.subject.includes('Sign in to manage'));
  }).toBe(true);
  const outbox = await request.get(`${h.CONTROL_ORIGIN}/__test/outbox?to=parent1%40example.test`).then((response) => response.json());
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
  await h.expectAccessible(page);

  const editableSibling = page.locator('.parent-registration').nth(1);
  await editableSibling.getByLabel('Player first name').fill('Player One');
  await editableSibling.getByRole('button', { name: 'Save changes' }).click();
  await expect(editableSibling.getByRole('heading', { name: 'Player One Ashford · E2E 15/U Ladies' })).toBeVisible();

  await page.getByLabel('New email address').fill('family@example.test');
  await page.getByRole('button', { name: 'Send confirmation link' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Your current email remains active until you confirm' })).toBeVisible();
  const changeOutbox = await request.get(`${h.CONTROL_ORIGIN}/__test/outbox?to=family%40example.test`).then((response) => response.json());
  const changeEmail = changeOutbox.messages.find((message: { subject: string }) => message.subject.endsWith('Confirm your new Netball Trials email'));
  const changeLink = changeEmail?.text.match(/https?:\/\/[^\s]+/)?.[0];
  expect(changeLink).toBeTruthy();
  await page.goto(changeLink!);
  await expect(page.getByRole('button', { name: 'Confirm email change' })).toBeVisible();
  await page.getByRole('button', { name: 'Confirm email change' }).click();
  await expect(page.getByText('Registrations linked to family@example.test.')).toBeVisible();
  await h.expectAccessible(page);
});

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
  await page.getByRole('link', { name: 'Look up by name instead' }).click();
  await page.getByLabel('Player name').fill('Arielle Ashford');
  await page.getByRole('button', { name: 'Check in' }).first().click();
  await expect(page.getByRole('status')).toHaveText(/Arielle Ashford, Number 70/);
});
