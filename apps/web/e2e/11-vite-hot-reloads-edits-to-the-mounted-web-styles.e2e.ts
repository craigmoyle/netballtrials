import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import * as h from './helpers';

test.beforeEach(async ({ request }) => h.resetE2eFixtures(request));

test('Vite hot-reloads edits to the mounted web stylesheet', async ({ page }) => {
  const stylesheet = fileURLToPath(new URL('../src/styles.css', import.meta.url));
  const original = await readFile(stylesheet, 'utf8');
  const marker = `hmr-${Date.now()}`;
  await page.goto('/check-in');
  await expect(page.locator('.app-main')).toBeVisible();
  try {
    await writeFile(stylesheet, `${original}\n.app-main { --rancher-hmr-probe: ${marker}; }\n`);
    await expect.poll(() => page.request.get(`/src/styles.css?probe=${marker}`).then((response) => response.text()), { timeout: 12_000 }).toContain(marker);
    await expect.poll(
      () => page.locator('.app-main').evaluate((element) => getComputedStyle(element).getPropertyValue('--rancher-hmr-probe').trim()),
      { timeout: 12_000 },
    ).toBe(marker);
  } finally {
    await page.close();
    await writeFile(stylesheet, original);
  }
});
