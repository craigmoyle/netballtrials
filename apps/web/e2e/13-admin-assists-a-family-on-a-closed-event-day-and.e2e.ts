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
  await page.getByLabel(/I confirm the player meets the eligibility requirements/).check();
  await page.getByRole('button', { name: 'Send next-step link' }).click();
  await expect(page.getByRole('heading', { name: 'Confirm your email' })).toBeVisible();
  await expect(page.getByText(/isn’t complete until the email is verified and payment is confirmed/i)).toBeVisible();
  await h.expectAccessible(page);

  const outbox = await request.get(`${h.CONTROL_ORIGIN}/__test/outbox?to=dayofparent%40example.test`).then((response) => response.json());
  const verificationEmail = outbox.messages.find((message: { subject: string }) => message.subject.endsWith('Confirm your Netball Trials email'));
  const verificationLink = verificationEmail?.text.match(/https?:\/\/[^\s]+/)?.[0];
  expect(verificationLink).toBeTruthy();
  const parentPage = await page.context().newPage();
  await parentPage.goto(verificationLink!);
  await parentPage.getByLabel('Player date of birth').fill('2012-05-04');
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
  await expect(page.getByText('69 of 70 checked in')).toBeVisible();
  await page.getByRole('link', { name: 'Find the player by name instead' }).click();
  const lookupResponse = page.waitForResponse((response) => response.url().endsWith('/api/check-in/lookup'));
  await page.getByLabel('Player name').fill('Day-of Player');
  expect(await (await lookupResponse).json()).toEqual([]);
  await h.expectAccessible(page);
  expect(externalRequests).toEqual([]);
});
