import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import * as h from './helpers';

test.beforeEach(async ({ request }) => h.resetE2eFixtures(request));

test('Admin can edit automatic email copy and both reminder times', async ({ page, request }, testInfo) => {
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
  const first = page.getByLabel('Send first reminder (hours before arrival time)');
  const final = page.getByLabel('Send final payment reminder (hours before arrival time)');
  await expect(first).toHaveValue('24');
  await expect(final).toHaveValue('1');
  await first.fill('48');
  await final.fill('2');
  await expect(page.getByText(/final payment reminder goes out Saturday 13 February at 6:30/)).toBeVisible();
  await page.getByText('Preview with sample details').last().click();
  await expect(page.getByText('Reminder: Sample Trials is coming up')).toBeVisible();
  await page.getByRole('button', { name: 'Save automatic email settings' }).click();
  await expect(page.getByRole('status')).toContainText('Automatic email settings saved');
  const saved = await h.adminGet(page, request, `${h.API_ORIGIN}/api/admin/settings/automatic-email`).then((response) => response.json());
  expect(saved).toMatchObject({ reminderSubject: 'Reminder: {{eventName}} is coming up', reminderLeadHours: 48, finalReminderLeadHours: 2 });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: testInfo.outputPath('automatic-email-settings-mobile.png'), fullPage: true });
  await h.expectAccessible(page);
});
