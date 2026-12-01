import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import * as h from './helpers';

test.beforeEach(async ({ request }) => h.resetE2eFixtures(request));

test('shows a recovery screen when an Admin page module fails to load', async ({ page, request }) => {
  await h.signIn(page, request);
  await page.route('**/src/admin/SettingsPage.tsx*', (route) => route.abort());
  await h.openAdminSetup(page, 'Settings');

  await expect(page.getByRole('heading', { name: 'This page couldn’t load' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reload page' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Return to Events' })).toHaveAttribute('href', '/admin/events');
});
