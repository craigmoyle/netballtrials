import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import * as h from './helpers';

test.beforeEach(async ({ request }) => h.resetE2eFixtures(request));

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
  const helpMenu = page.locator('nav[aria-label="Administration"] details.admin-help-menu');
  await helpMenu.locator('summary').click();
  await helpMenu.getByRole('link', { name: 'Admin guide' }).click();
  await expect(page.getByRole('heading', { name: 'Admin help' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Planning and printing' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await h.expectAccessible(page);
  await page.getByRole('link', { name: 'Release notes', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Release notes', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Faster planning, safer delivery/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await h.expectAccessible(page);
});
