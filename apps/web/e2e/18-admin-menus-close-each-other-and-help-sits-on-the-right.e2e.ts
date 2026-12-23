import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import * as h from './helpers';

test.beforeEach(async ({ request }) => h.resetE2eFixtures(request));

test('Admin menus close each other, close on outside click or Escape, and Help sits on the right', async ({ page, request }) => {
  await h.signIn(page, request);
  const nav = page.locator('nav[aria-label="Administration"]');
  const reports = nav.locator('details').filter({ hasText: 'Reports' });
  const setup = nav.locator('details.admin-setup-menu');
  const help = nav.locator('details.admin-help-menu');

  await reports.locator('summary').click();
  await expect(reports).toHaveJSProperty('open', true);
  await setup.locator('summary').click();
  await expect(setup).toHaveJSProperty('open', true);
  await expect(reports).toHaveJSProperty('open', false);
  await expect(reports.getByRole('link')).toHaveCount(0);
  await help.locator('summary').click();
  await expect(help).toHaveJSProperty('open', true);
  await expect(setup).toHaveJSProperty('open', false);

  await page.keyboard.press('Escape');
  await expect(help).toHaveJSProperty('open', false);
  await expect(help.locator('summary')).toBeFocused();

  await reports.locator('summary').click();
  await page.getByRole('heading', { name: 'Events' }).click();
  await expect(reports).toHaveJSProperty('open', false);

  await page.setViewportSize({ width: 1280, height: 900 });
  const helpBox = await help.boundingBox();
  const setupBox = await setup.boundingBox();
  const signOutBox = await page.getByRole('button', { name: 'Sign out' }).boundingBox();
  expect(helpBox!.x).toBeGreaterThan(setupBox!.x);
  expect(helpBox!.x + helpBox!.width).toBeLessThanOrEqual(signOutBox!.x);
  await help.locator('summary').click();
  const panel = await help.locator('.admin-nav-menu-links').boundingBox();
  expect(panel!.x + panel!.width).toBeLessThanOrEqual(1280);
  // The open panel covers part of the page, so check it alone, then the page with it closed.
  expect((await new AxeBuilder({ page }).include('.admin-help-menu').analyze()).violations).toEqual([]);
  await page.keyboard.press('Escape');
  await h.expectAccessible(page);
});
