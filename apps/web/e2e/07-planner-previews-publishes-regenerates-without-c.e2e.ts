import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import * as h from './helpers';

test.beforeEach(async ({ request }) => h.resetE2eFixtures(request));

test('planner previews, publishes, regenerates without changing the prefix, and prints landscape sheets', async ({ page, request }) => {
  await h.signIn(page, request);
  await page.getByRole('link', { name: 'E2E 15/U Ladies' }).click();
  await h.openEventTool(page, 'Plan rounds');
  await expect(page.getByText(/69 checked-in players/i)).toBeVisible();
  await expect(page.getByText(/minimum round lower bound: \d+/i)).toBeVisible();
  for (const viewport of [{ width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1280, height: 900 }]) {
    await page.setViewportSize(viewport);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
  }
  await h.expectAccessible(page);
  await page.getByRole('button', { name: 'Generate draft' }).click();
  await expect(page.locator('table caption', { hasText: 'schedule preview' })).toBeVisible();
  const generatedPlan = await h.adminGet(page, request, `${h.API_ORIGIN}/api/admin/events/${h.fixtures.mainEventId}/plan`).then((response) => response.json());
  expect(generatedPlan.slots).toHaveLength(generatedPlan.rounds * 42);
  await expect(page.locator('table.schedule-preview tbody tr')).toHaveCount(generatedPlan.slots.length);
  await expect(h.workspace(page).getByRole('link', { name: 'Print selector sheets' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(h.workspace(page).getByRole('link', { name: 'Print selector sheets' })).toBeVisible();

  const publishedBeforeResponse = await h.adminGet(page, request, `${h.API_ORIGIN}/api/admin/events/${h.fixtures.mainEventId}/plan?published=true`);
  expect(publishedBeforeResponse.status()).toBe(200);
  const publishedBefore = await publishedBeforeResponse.json();
  await page.getByLabel('Regenerate from round').fill('2');
  await page.getByRole('button', { name: 'Regenerate future rounds' }).click();
  await expect(page.getByText(/Draft revision 2/)).toBeVisible();
  const draftResponse = await h.adminGet(page, request, `${h.API_ORIGIN}/api/admin/events/${h.fixtures.mainEventId}/plan`);
  expect(draftResponse.status()).toBe(200);
  const draft = await draftResponse.json();
  const prefix = (plan: { slots: Array<{ round: number; court: number; position: string; team: number; registrationId: string }> }) =>
    plan.slots.filter((slot) => slot.round === 1).map(({ round, court, position, team, registrationId }) => ({ round, court, position, team, registrationId })).sort((a, b) => `${a.court}:${a.position}:${a.team}`.localeCompare(`${b.court}:${b.position}:${b.team}`));
  expect(prefix(draft)).toEqual(prefix(publishedBefore));
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(page.getByText(/Published revision 2/)).toBeVisible();
  const publishedAfterResponse = await h.adminGet(page, request, `${h.API_ORIGIN}/api/admin/events/${h.fixtures.mainEventId}/plan?published=true`);
  expect(publishedAfterResponse.status()).toBe(200);
  const publishedAfter = await publishedAfterResponse.json();
  await h.workspace(page).getByRole('link', { name: 'Print selector sheets' }).click();
  await expect(page.locator('.sheet-preview .sheet')).toHaveCount(publishedAfter.rounds * 3);
  await expect(page.getByRole('button', { name: 'Print selector sheets' })).toBeVisible();
  const selectorText = await page.locator('.sheet-preview').textContent() ?? '';
  for (const value of ['Team A', 'Team B', 'White', 'Black', 'Grey', 'Orange', 'Number', 'Choices', 'Rating', 'Notes/Feedback']) expect(selectorText).toContain(value);
  const firstSheetSlot = publishedBefore.slots.find((slot: { round: number; court: number }) => slot.round === 1 && slot.court === 1);
  const firstSheetPlayer = publishedBefore.players.find((player: { registrationId: string }) => player.registrationId === firstSheetSlot.registrationId);
  const expectedChoices = [firstSheetPlayer.rank1Position, firstSheetPlayer.rank2Position, firstSheetPlayer.rank3Position].filter(Boolean).join(', ');
  const playerChoice = page.locator('.sheet-preview .sheet').locator('tr').filter({ hasText: firstSheetPlayer.playerName }).first().locator('td').nth(2);
  await expect(playerChoice).toHaveText(expectedChoices);
  expect(selectorText).not.toMatch(/parent\d+@example\.test|amountCents|paymentIntentId/);
  await h.expectAccessible(page);

  await page.emulateMedia({ media: 'print' });
  expect(await page.locator('.selector-print__color-swatch').first().evaluate((element) => getComputedStyle(element).printColorAdjust)).toBe('exact');
  expect(await page.locator('.app-header').evaluate((element) => getComputedStyle(element).visibility)).toBe('hidden');
  expect(await page.locator('.sheets-page > header').evaluate((element) => getComputedStyle(element).display)).toBe('none');
  const selectorPdf = await page.pdf({ path: '/tmp/netball-e2e-selector-sheets.pdf', preferCSSPageSize: true, printBackground: true, displayHeaderFooter: false });
  const selectorPdfText = Buffer.from(selectorPdf).toString('latin1');
  expect(selectorPdfText.match(/\/Type\s*\/Page\b/g) ?? []).toHaveLength(publishedAfter.rounds * 3);
  const selectorMediaBox = selectorPdfText.match(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/);
  expect(selectorMediaBox).not.toBeNull();
  expect(Number(selectorMediaBox?.[1])).toBeCloseTo(842, 0);
  expect(Number(selectorMediaBox?.[2])).toBeCloseTo(595, 0);

  await page.emulateMedia({ media: 'screen' });
  await page.getByRole('link', { name: 'Open blank sheet' }).click();
  await expect(page.getByRole('heading', { name: 'Blank game sheet' })).toBeVisible();
  await expect(page.locator('.sheet-preview .sheet')).toHaveCount(1);
  const blankText = await page.locator('.sheet-preview').innerText();
  for (const value of ['E2E 15/U Ladies', '2027-09-12', 'Round:', 'Court:', 'Team A colour:', 'Team B colour:', 'GS', 'GA', 'WA', 'C', 'WD', 'GD', 'GK', 'Number', 'Player', 'Rating', 'Notes/Feedback']) expect(blankText).toContain(value);
  expect(blankText).not.toMatch(/parent\d+@example\.test|amountCents|paymentIntentId/);
  expect(await page.locator('.sheet-preview .sheet').count()).toBe(1);
  await expect(page.getByRole('link', { name: 'Back to selector sheets' })).toHaveAttribute('href', `/admin/events/${h.fixtures.mainEventId}/sheets`);
  await expect(page.getByRole('button', { name: 'Print blank game sheet' })).toBeVisible();
  await h.expectAccessible(page);

  await page.emulateMedia({ media: 'print' });
  expect(await page.locator('.app-header').evaluate((element) => getComputedStyle(element).visibility)).toBe('hidden');
  expect(await page.locator('.sheets-page > header').evaluate((element) => getComputedStyle(element).display)).toBe('none');
  const blankPdf = await page.pdf({ path: '/tmp/netball-e2e-blank-game-sheet.pdf', preferCSSPageSize: true, printBackground: true, displayHeaderFooter: false });
  const blankPdfText = Buffer.from(blankPdf).toString('latin1');
  expect(blankPdfText.match(/\/Type\s*\/Page\b/g) ?? []).toHaveLength(1);
  const blankMediaBox = blankPdfText.match(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/);
  expect(blankMediaBox).not.toBeNull();
  expect(Number(blankMediaBox?.[1])).toBeCloseTo(842, 0);
  expect(Number(blankMediaBox?.[2])).toBeCloseTo(595, 0);
});
