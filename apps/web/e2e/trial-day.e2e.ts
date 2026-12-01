import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import * as h from './helpers';

test.beforeEach(async ({ request }) => h.resetE2eFixtures(request));

test('Admin assists a family on a closed event day and parent verifies email before Checkout', async ({ page, request }) => {
  const externalRequests: string[] = [];
  page.on('request', (requestEvent) => {
    const url = new URL(requestEvent.url());
    if (['http:', 'https:'].includes(url.protocol) && !['localhost', '127.0.0.1'].includes(url.hostname)) externalRequests.push(requestEvent.url());
  });
  await h.signIn(page, request);
  const eventUrl = `${h.API_ORIGIN}/api/admin/events/${h.fixtures.mainEventId}`;
  const eventDate = await h.adminPatch(page, request, eventUrl, h.eventDayPatch());
  expect(eventDate.status()).toBe(200);
  const closedEvent = await h.adminPost(page, request, `${eventUrl}/close`, {});
  expect(closedEvent.status()).toBe(200);
  await page.getByRole('link', { name: 'E2E 15/U Ladies' }).click();
  await expect(page.getByRole('heading', { name: 'Edit event' })).toBeVisible();
  await h.openEventTool(page, 'Event operations');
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
  await h.expectAccessible(page);

  const outbox = await request.get(`${h.CONTROL_ORIGIN}/__test/outbox?to=dayofparent%40example.test`).then((response) => response.json());
  const verificationEmail = outbox.messages.find((message: { subject: string }) => message.subject.endsWith('Confirm your Netball Trials email'));
  const verificationLink = verificationEmail?.text.match(/https?:\/\/[^\s]+/)?.[0];
  expect(verificationLink).toBeTruthy();
  const parentPage = await page.context().newPage();
  await parentPage.goto(verificationLink!);
  await parentPage.getByRole('button', { name: 'Confirm email and continue' }).click();
  await expect(parentPage.getByRole('heading', { name: 'Manage registrations' })).toBeVisible();
  await parentPage.getByRole('button', { name: 'Continue to Checkout' }).click();
  await expect(parentPage.getByRole('heading', { name: 'Test payment simulation' })).toBeVisible();
  await h.expectAccessible(parentPage);
  await expect(parentPage.getByText(/no real payment will be taken/i)).toBeVisible();
  await parentPage.close();

  await page.goto(`/admin/events/${h.fixtures.mainEventId}/incomplete`);
  await expect(page.getByRole('heading', { name: 'Incomplete registrations' })).toBeVisible();
  const incompleteRow = page.getByRole('row', { name: /Day-of Player/ });
  await expect(incompleteRow).toContainText('Payment pending');
  await incompleteRow.getByRole('button', { name: 'Send payment reminder' }).click();
  await expect(page.getByRole('status')).toContainText('Payment reminder sent to dayofparent@example.test.');
  await expect(incompleteRow).toContainText('Reminder sent');
  await h.expectAccessible(page);

  const rosterResponse = await h.adminGet(page, request, `${eventUrl}/roster`);
  expect(rosterResponse.status()).toBe(200);
  const roster = await rosterResponse.json();
  expect(roster.registrations).toContainEqual(expect.objectContaining({ playerName: 'Day-of Player', status: 'PENDING', checkedInAt: null }));

  await page.goto(`/admin/events/${h.fixtures.mainEventId}/check-in`);
  await expect(page.getByRole('heading', { name: 'E2E 15/U Ladies' })).toBeVisible();
  await expect(page.getByText('69 of 70 arrived')).toBeVisible();
  await page.getByRole('link', { name: 'Look up by name instead' }).click();
  const lookupResponse = page.waitForResponse((response) => response.url().includes('/api/check-in/lookup?'));
  await page.getByLabel('Player name').fill('Day-of Player');
  expect(await (await lookupResponse).json()).toEqual([]);
  await h.expectAccessible(page);
  expect(externalRequests).toEqual([]);
});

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
  await expect(page.getByText('69 of 70 arrived')).toBeVisible();
  await h.expectAccessible(page);
  await h.expectSkipNavigation(page);
  await page.getByRole('link', { name: 'Look up by name instead' }).click();
  await page.getByLabel('Player name').fill('Arielle Ashford');
  await page.getByRole('button', { name: 'Check in' }).click();
  await expect(page.getByRole('status')).toHaveText(/Arielle Ashford, Number 70/);
  await expect(page.getByText('70 of 70 arrived')).toBeVisible();
  await expect(page.getByText(/parent1@example\.test/)).toHaveCount(0);
  await h.expectAccessible(page);
  await page.getByRole('button', { name: 'Undo last check-in' }).click();
  await expect(page.getByText('69 of 70 arrived')).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('registration overview compares open events and links to Admin help', async ({ page, request }, testInfo) => {
  await h.signIn(page, request);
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
  await h.expectAccessible(page);
  await page.getByRole('link', { name: 'Help', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Admin help' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Planning and printing' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await h.expectAccessible(page);
});

test('Admin can edit automatic email copy while the fixed reminder lead time stays at 24 hours', async ({ page, request }, testInfo) => {
  await h.signIn(page, request);
  await h.openAdminSetup(page, 'Settings');
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Admin access' })).toBeVisible();
  await expect(page.getByText(new RegExp(`${h.fixtures.adminEmail} — Admin since`))).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('automatic-email-settings-desktop.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await h.expectAccessible(page);
  await page.screenshot({ path: testInfo.outputPath('automatic-email-settings-mobile.png'), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByLabel('Reminder subject').fill('Reminder: {{eventName}} is coming up');
  await expect(page.getByLabel('Send reminder (hours before event start)')).toHaveValue('24');
  await expect(page.getByLabel('Send reminder (hours before event start)')).toHaveAttribute('readonly');
  await page.getByText('Preview with sample details').last().click();
  await expect(page.getByText('Reminder: Sample Trials is coming up')).toBeVisible();
  await page.getByRole('button', { name: 'Save automatic email settings' }).click();
  await expect(page.getByRole('status')).toContainText('Automatic email settings saved');
  const saved = await h.adminGet(page, request, `${h.API_ORIGIN}/api/admin/settings/automatic-email`).then((response) => response.json());
  expect(saved).toMatchObject({ reminderSubject: 'Reminder: {{eventName}} is coming up', reminderLeadHours: 24 });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: testInfo.outputPath('automatic-email-settings-mobile.png'), fullPage: true });
  await h.expectAccessible(page);
});

test('Full Game List supports the 390px viewport and accessible round editing', async ({ page, request }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await h.signIn(page, request);
  await page.getByRole('link', { name: 'E2E 15/U Ladies' }).click();
  await h.openEventTool(page, 'Plan rounds');
  await expect(page.getByText(/playing window 09:00–12:00/i)).toBeVisible();
  await page.getByRole('button', { name: 'Generate draft' }).click();
  await expect(page.getByRole('button', { name: 'Publish revision' })).toBeVisible();
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(h.workspace(page).getByRole('link', { name: 'Print selector sheets' })).toBeVisible();
  await page.getByRole('link', { name: 'Adjust event settings' }).click();
  await expect(page.getByRole('heading', { name: 'Edit event' })).toBeVisible();
  await h.openEventTool(page, 'Full Game List');
  await expect(page.getByRole('heading', { name: 'Full Game List' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Round 1' })).toBeVisible();
  const reviewDirectory = fileURLToPath(new URL('../../../.impeccable/review/full-game-list/', import.meta.url));
  await mkdir(reviewDirectory, { recursive: true });
  const reviewPage = await page.context().newPage();
  await reviewPage.setViewportSize({ width: 390, height: 844 });
  await reviewPage.goto(`/admin/events/${h.fixtures.mainEventId}/games`);
  await expect(reviewPage.getByRole('heading', { name: 'Round 1' })).toBeVisible();
  await reviewPage.evaluate(() => window.scrollTo(0, 0));
  expect(await reviewPage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await reviewPage.screenshot({ path: `${reviewDirectory}/mobile-viewport.png` });
  await reviewPage.screenshot({ path: `${reviewDirectory}/mobile.png`, fullPage: true });
  await h.expectAccessible(reviewPage);
  await reviewPage.getByRole('button', { name: 'Edit round 1' }).click();
  await expect(reviewPage.getByText('Use player and destination menus instead')).toBeVisible();
  await expect(reviewPage.getByLabel('Player to move')).toBeHidden();
  await reviewPage.getByText('Use player and destination menus instead').click();
  await expect(reviewPage.getByLabel('Player to move')).toBeVisible();
  await expect(reviewPage.getByLabel('Destination slot')).toBeVisible();
  expect(await reviewPage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await reviewPage.screenshot({ path: `${reviewDirectory}/editor-mobile.png`, fullPage: true });
  await h.expectAccessible(reviewPage);
  await h.openEventTool(reviewPage, 'Player Statistics');
  expect(await reviewPage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  expect(await reviewPage.locator('.player-statistics-table tbody tr').first().evaluate((element) => getComputedStyle(element).display)).toBe('grid');
  await h.expectAccessible(reviewPage);
  await h.openEventTool(reviewPage, 'Player Reference');
  expect(await reviewPage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const mobileReferenceSticky = await reviewPage.locator('.player-reference-table tbody tr').first().locator('th').evaluate((element) => getComputedStyle(element).position);
  expect(mobileReferenceSticky).toBe('sticky');
  await h.expectAccessible(reviewPage);
  await reviewPage.close();

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => window.scrollTo(0, 0));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1440);
  await page.screenshot({ path: `${reviewDirectory}/desktop.png`, fullPage: true });
  await h.expectAccessible(page);

  await h.openEventTool(page, 'Player Statistics');
  const statistics = page.getByRole('table', { name: 'Player Statistics' });
  await expect(statistics.getByRole('columnheader', { name: 'Position 1' })).toBeVisible();
  await statistics.getByRole('button', { name: 'Games', exact: true }).click();
  await expect(statistics.getByRole('columnheader', { name: 'Games', exact: true })).toHaveAttribute('aria-sort', 'ascending');
  await h.openEventTool(page, 'Player Reference');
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
  await h.openEventTool(page, 'Full Game List');

  const publishedBefore = await h.adminGet(page, request, `${h.API_ORIGIN}/api/admin/events/${h.fixtures.mainEventId}/plan?published=true`).then((response) => response.json());
  const leavers = publishedBefore.players.filter((player: { active: boolean; registrationId: string }) =>
    player.active && publishedBefore.slots.some((slot: { registrationId: string; round: number }) =>
      slot.registrationId === player.registrationId && slot.round >= 1,
    ),
  ).slice(0, 28);
  expect(leavers).toHaveLength(28);
  await page.setViewportSize({ width: 390, height: 844 });
  await h.openRosterChanges(page);
  await page.getByRole('button', { name: 'Remove early leaver' }).click();
  for (const player of leavers as Array<{ playerName: string }>) {
    await page.getByLabel(`Remove ${player.playerName} from round 1 onward`).check();
  }
  await page.getByRole('button', { name: 'Rebuild fixtures from round' }).click();
  await expect(page.getByRole('alert')).toContainText(/41 checked-in players cannot fill 3 courts \(need 42\)/i);
  const publishedAfter = await h.adminGet(page, request, `${h.API_ORIGIN}/api/admin/events/${h.fixtures.mainEventId}/plan?published=true`).then((response) => response.json());
  const latest = await h.adminGet(page, request, `${h.API_ORIGIN}/api/admin/events/${h.fixtures.mainEventId}/plan`).then((response) => response.json());
  expect(publishedAfter.id).toBe(publishedBefore.id);
  expect(latest.id).toBe(publishedBefore.id);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await h.expectAccessible(page);
});
