import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import * as h from './helpers';

test.beforeEach(async ({ request }) => h.resetE2eFixtures(request));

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
