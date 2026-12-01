import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import * as h from './helpers';

test.beforeEach(async ({ request }) => h.resetE2eFixtures(request));

test('public navigation exposes all sign-in flows and serves the home logo locally', async ({ page }) => {
  const externalRequests: string[] = [];
  page.on('request', (requestEvent) => {
    const url = new URL(requestEvent.url());
    if (['http:', 'https:'].includes(url.protocol) && !['localhost', '127.0.0.1'].includes(url.hostname)) externalRequests.push(requestEvent.url());
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Upcoming trials' })).toBeVisible();
  await h.expectAccessible(page);
  await h.expectSkipNavigation(page);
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
  await h.expectAccessible(page);
  await expect(signIn.getByRole('link', { name: 'Check-in login' })).toHaveAttribute('href', '/check-in');
  await signIn.getByRole('link', { name: 'Check-in login' }).click();
  await expect(page).toHaveURL(/\/check-in$/);
  await expect(page.getByRole('heading', { name: 'Check-in' })).toBeVisible();
  await expect(page.getByLabel('Trial', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Event PIN')).toBeVisible();
  await h.expectAccessible(page);
  expect(externalRequests).toEqual([]);
});
