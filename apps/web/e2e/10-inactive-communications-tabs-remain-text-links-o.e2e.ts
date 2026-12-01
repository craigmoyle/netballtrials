import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import * as h from './helpers';

test.beforeEach(async ({ request }) => h.resetE2eFixtures(request));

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
