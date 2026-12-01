import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import * as h from './helpers';

test.beforeEach(async ({ request }) => h.resetE2eFixtures(request));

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
