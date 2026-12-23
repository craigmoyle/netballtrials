import { expect, type APIRequestContext, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { melbourneDateKey } from '@netball-trials/types';

type Fixtures = {
  mainEventId: string;
  ticketToken: string;
  adminEmail: string;
};

export const WEB_PORT = process.env.E2E_WEB_PORT ?? '5173';
export const API_PORT = process.env.E2E_API_PORT ?? '3000';
export const API_ORIGIN = `http://localhost:${API_PORT}`;
export const CONTROL_ORIGIN = `http://localhost:${process.env.E2E_CONTROL_PORT ?? '3001'}`;
export let fixtures: Fixtures;

export async function expectSkipNavigation(page: Page): Promise<void> {
  const skipLink = page.getByRole('link', { name: 'Skip to main content' });
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Tab');
  await expect(skipLink).toBeFocused();
  const box = await skipLink.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height).toBeLessThan(80);
  await page.keyboard.press('Enter');
  await expect(page.locator('#main-content')).toBeFocused();
}

export async function signIn(page: Page, request: APIRequestContext): Promise<void> {
  await page.goto('/');
  await page.getByRole('link', { name: 'Admin sign-in' }).click();
  await expect(page).toHaveURL(/\/admin\/login$/);
  await page.getByLabel('Email').fill(fixtures.adminEmail);
  await page.getByRole('button', { name: /send sign-in link/i }).click();
  await expect(page.getByRole('heading', { name: /check your email/i })).toBeVisible();
  const outbox = await request.get(`${CONTROL_ORIGIN}/__test/outbox?to=${encodeURIComponent(fixtures.adminEmail)}`).then((response) => response.json());
  const email = outbox.messages.find((message: { subject: string }) => message.subject.includes('Sign in'));
  const link = email?.text.match(/https?:\/\/[^\s]+/)?.[0];
  expect(link).toBeTruthy();
  await page.goto(link!);
  await page.getByRole('button', { name: 'Continue to Admin sign-in' }).click();
  await expect(page.getByRole('heading', { name: 'Events' })).toBeVisible();
  await page.goto('/');
  await page.getByRole('link', { name: 'Admin sign-in' }).click();
  await expect(page.getByRole('heading', { name: 'Events' })).toBeVisible();
  await expectSkipNavigation(page);
}

export async function openAdminArea(page: Page, name: string): Promise<void> {
  const nav = page.locator('nav[aria-label="Administration"]');
  const direct = nav.getByRole('link', { name, exact: true });
  if (await direct.count()) {
    await direct.click();
    return;
  }
  const menu = nav.locator('details').filter({ hasText: 'Reports' });
  if (!await menu.evaluate((element) => (element as HTMLDetailsElement).open)) await menu.locator('summary').click();
  await menu.getByRole('link', { name, exact: true }).click();
}

export async function openAdminSetup(page: Page, name: string): Promise<void> {
  const menu = page.locator('nav[aria-label="Administration"] details.admin-setup-menu');
  if (!await menu.evaluate((element) => (element as HTMLDetailsElement).open)) await menu.locator('summary').click();
  await menu.getByRole('link', { name, exact: true }).click();
}

export async function openEventTool(page: Page, name: string): Promise<void> {
  const nav = page.getByRole('navigation', { name: 'Event workflows' });
  await expect(nav).toBeVisible();
  const toggle = nav.getByRole('button', { name: /^Event tools/ });
  if (await toggle.isVisible() && (await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await nav.getByRole('link', { name, exact: true }).click();
}

// The public form confirms email first; the verified parent then continues to fake Checkout.
export async function submitPublicRegistration(page: Page, request: APIRequestContext): Promise<string> {
  const email = await page.getByLabel('Parent or guardian email').inputValue();
  const dateOfBirth = await page.getByLabel('Player date of birth').inputValue();
  const response = page.waitForResponse((candidate) => candidate.request().method() === 'POST' && /\/api\/public\/events\/[^/]+\/registrations$/.test(new URL(candidate.url()).pathname));
  await page.getByRole('button', { name: 'Continue to email verification' }).click();
  expect(await (await response).json()).toEqual({ status: 'received' });
  await expect(page.getByRole('heading', { name: 'Confirm your email' })).toBeVisible();

  const outbox = await request.get(`${CONTROL_ORIGIN}/__test/outbox?to=${encodeURIComponent(email)}`).then((result) => result.json());
  const verification = outbox.messages.find((message: { subject: string }) => message.subject.endsWith('Confirm your Netball Trials email'));
  const verificationLink = verification?.text.match(/https?:\/\/[^\s]+/)?.[0];
  expect(verificationLink).toBeTruthy();
  await page.goto(verificationLink!);
  await page.getByLabel('Player date of birth').fill(dateOfBirth);
  await page.getByRole('button', { name: 'Confirm email and continue' }).click();
  await expect(page.getByRole('heading', { name: 'Manage registrations' })).toBeVisible();
  await expect(page.getByText(/Email confirmed. Payment is still pending/i)).toBeVisible();

  const checkoutResponse = page.waitForResponse((candidate) => candidate.request().method() === 'POST' && /\/api\/parent\/registrations\/[^/]+\/checkout$/.test(new URL(candidate.url()).pathname));
  await page.getByRole('button', { name: 'Continue to Checkout' }).click();
  const checkout = await (await checkoutResponse).json() as { simulationToken?: string };
  expect(checkout.simulationToken).toBeTruthy();
  await expect(page.getByRole('heading', { name: 'Test payment simulation' })).toBeVisible();
  return checkout.simulationToken!;
}

// Roster-change tools on the Full Game List start collapsed so assignments lead.
export async function openRosterChanges(page: Page): Promise<void> {
  const disclosure = page.locator('details.game-roster-changes');
  if (!(await disclosure.evaluate((element) => (element as HTMLDetailsElement).open))) {
    await disclosure.getByText('Roster changes').click();
  }
}

export function workspace(page: Page) {
  return page.locator('main > section');
}

export async function adminGet(page: Page, request: APIRequestContext, url: string) {
  const session = (await page.context().cookies(API_ORIGIN)).find((cookie) => cookie.name === 'nt_session');
  expect(session, 'verified browser session cookie').toBeTruthy();
  return request.get(url, { headers: { cookie: `nt_session=${session!.value}` } });
}

export async function adminPost(page: Page, request: APIRequestContext, url: string, data: unknown) {
  const session = (await page.context().cookies(API_ORIGIN)).find((cookie) => cookie.name === 'nt_session');
  expect(session, 'verified browser session cookie').toBeTruthy();
  return request.post(url, { headers: { cookie: `nt_session=${session!.value}` }, data });
}

export async function adminPatch(page: Page, request: APIRequestContext, url: string, data: unknown) {
  const session = (await page.context().cookies(API_ORIGIN)).find((cookie) => cookie.name === 'nt_session');
  expect(session, 'verified browser session cookie').toBeTruthy();
  return request.patch(url, { headers: { cookie: `nt_session=${session!.value}` }, data });
}

export function eventDayPatch() {
  return {
    eventDate: melbourneDateKey(new Date()),
    registrationClosesAt: new Date(Date.now() - 24 * 60 * 60_000).toISOString(),
  };
}

export async function expectAccessible(page: Page): Promise<void> {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(result.violations.map((violation) => ({
    id: violation.id,
    impact: violation.impact,
    description: violation.description,
    nodes: violation.nodes.map((node) => node.target),
  }))).toEqual([]);
}

export async function resetE2eFixtures(request: APIRequestContext) {
  const ready = await request.get(`${CONTROL_ORIGIN}/__test/ready`);
  expect(ready.ok()).toBeTruthy();
  expect(await ready.json()).toEqual({ status: 'ready' });
  const response = await request.post(`${CONTROL_ORIGIN}/__test/reset`);
  expect(response.ok()).toBeTruthy();
  fixtures = await response.json();
}
