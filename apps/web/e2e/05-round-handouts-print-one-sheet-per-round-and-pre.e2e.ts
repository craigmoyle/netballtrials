import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import * as h from './helpers';

test.beforeEach(async ({ request }) => h.resetE2eFixtures(request));

test('Round handouts print one sheet per round and preview both orientations', async ({ page, request }, testInfo) => {
  await h.signIn(page, request);
  await page.getByRole('link', { name: 'E2E 15/U Ladies' }).click();
  await h.openEventTool(page, 'Plan rounds');
  await page.getByRole('button', { name: 'Generate draft' }).click();
  await page.getByRole('button', { name: 'Publish revision' }).click();
  let publishedRounds = 0;
  await expect.poll(async () => {
    const response = await h.adminGet(page, request, `${h.API_ORIGIN}/api/admin/events/${h.fixtures.mainEventId}/plan?published=true`);
    if (!response.ok()) return 0;
    publishedRounds = (await response.json()).rounds ?? 0;
    return publishedRounds;
  }).toBeGreaterThan(0);

  await h.openEventTool(page, 'Round handouts');
  await expect(page.getByRole('heading', { name: 'Round handouts' })).toBeVisible();
  const sheets = page.locator('.round-print-sheet');
  await expect(sheets).toHaveCount(publishedRounds);
  await expect(sheets.first().getByRole('heading', { name: 'Not playing this round' })).toBeVisible();
  await expect(sheets.first().getByRole('region', { name: 'Not playing this round' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Landscape' })).toBeChecked();
  await page.screenshot({ path: testInfo.outputPath('round-handouts-landscape.png'), fullPage: true });
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByText('TEST — not for operational use')).toBeVisible();
  const landscapePdf = await page.pdf({ preferCSSPageSize: true });
  await writeFile(testInfo.outputPath('round-handouts-landscape.pdf'), landscapePdf);
  const landscapePdfText = landscapePdf.toString('latin1');
  const landscapePages = [...landscapePdfText.matchAll(/\/Type\s*\/Page\b/g)];
  const landscapeBoxes = [...landscapePdfText.matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/g)];
  expect(landscapePages).toHaveLength(publishedRounds);
  expect(landscapeBoxes.length).toBeGreaterThan(0);
  expect(Number(landscapeBoxes[0]![1])).toBeGreaterThan(Number(landscapeBoxes[0]![2]));

  await page.emulateMedia({ media: 'screen' });
  await page.getByRole('radio', { name: 'Portrait' }).check();
  await expect(page.locator('.round-sheet-preview')).toHaveAttribute('data-orientation', 'portrait');
  await page.screenshot({ path: testInfo.outputPath('round-handouts-portrait.png'), fullPage: true });
  await h.expectAccessible(page);
  await page.emulateMedia({ media: 'print' });
  const portraitPdf = await page.pdf({ preferCSSPageSize: true });
  const portraitPdfText = portraitPdf.toString('latin1');
  const portraitPages = [...portraitPdfText.matchAll(/\/Type\s*\/Page\b/g)];
  const portraitBoxes = [...portraitPdfText.matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/g)];
  expect(portraitPages).toHaveLength(publishedRounds);
  expect(portraitBoxes.length).toBeGreaterThan(0);
  expect(Number(portraitBoxes[0]![2])).toBeGreaterThan(Number(portraitBoxes[0]![1]));
  await writeFile(testInfo.outputPath('round-handouts-portrait.pdf'), portraitPdf);
});
