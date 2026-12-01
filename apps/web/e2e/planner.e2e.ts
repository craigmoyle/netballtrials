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

test('Admin manages a live plan safely after a late arrival and early leaver', async ({ page, request }) => {
  const externalRequests: string[] = [];
  page.on('request', (requestEvent) => {
    const url = new URL(requestEvent.url());
    if (['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol) && !['localhost', '127.0.0.1'].includes(url.hostname)) externalRequests.push(requestEvent.url());
  });
  await h.signIn(page, request);
  const eventDate = await h.adminPatch(page, request, `${h.API_ORIGIN}/api/admin/events/${h.fixtures.mainEventId}`, h.eventDayPatch());
  expect(eventDate.status()).toBe(200);
  await page.getByRole('link', { name: 'E2E 15/U Ladies' }).click();
  await h.openEventTool(page, 'Plan rounds');
  await page.getByRole('button', { name: 'Generate draft' }).click();
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(h.workspace(page).getByRole('link', { name: 'Print selector sheets' })).toBeVisible();

  const eventUrl = `${h.API_ORIGIN}/api/admin/events/${h.fixtures.mainEventId}`;
  const planUrl = `${eventUrl}/plan`;
  const publishedResponse = await h.adminGet(page, request, `${planUrl}?published=true`);
  expect(publishedResponse.status()).toBe(200);
  const originalPlan = await publishedResponse.json();
  const firstSlot = originalPlan.slots.find((slot: { round: number }) => slot.round === 1);
  expect(firstSlot).toBeTruthy();
  const playerOneId = firstSlot.registrationId;
  const playerOne = originalPlan.players.find((player: { registrationId: string }) => player.registrationId === playerOneId);
  const playerOneName = playerOne.playerName as string;
  const playerOneNumber = playerOne.bibNumber as number;
  const targetSlot = originalPlan.slots.find((slot: { round: number; court: number; position: string; team: number; registrationId: string }) =>
    slot.round === 1 && slot.court === firstSlot.court && slot.position === firstSlot.position && slot.team !== firstSlot.team);
  expect(firstSlot).toBeTruthy();
  expect(targetSlot).toBeTruthy();
  const keyFor = (slot: { round: number; court: number; position: string; team: number }) => `${slot.round}:${slot.court}:${slot.position}:${slot.team}`;
  const planRoundInput = (plan: { slots: Array<{ round: number; court: number; position: string; team: number; registrationId: string }> }, round: number) =>
    plan.slots.filter((slot) => slot.round === round).map(({ round: slotRound, court, position, team, registrationId }) => ({ round: slotRound, court, position, team, registrationId }));
  const performMove = async (round: number, registrationId: string, slot: { round: number; court: number; position: string; team: number }) => {
    await page.getByRole('button', { name: `Edit round ${round}` }).click();
    await page.getByText('Use player and destination menus instead').click();
    await page.getByLabel('Player to move').selectOption(registrationId);
    await page.getByLabel('Destination slot').selectOption(keyFor(slot));
    await page.getByRole('button', { name: 'Move or substitute' }).click();
  };

  await page.goto(`/admin/events/${h.fixtures.mainEventId}/games`);
  await expect(page.getByRole('heading', { name: 'Full Game List' })).toBeVisible();
  await h.expectAccessible(page);
  for (const color of ['White', 'Black', 'Grey', 'Orange']) await expect(page.getByText(color).first()).toBeVisible();

  await page.getByRole('button', { name: 'Edit round 1' }).click();
  const dragSource = page.getByRole('button', { name: `Move ${playerOneName}, Number ${playerOneNumber}` });
  const dragTarget = page.locator(`[data-game-slot-key="${keyFor(targetSlot)}"]`);
  await dragSource.scrollIntoViewIfNeeded();
  await dragTarget.scrollIntoViewIfNeeded();
  const sourceBounds = await dragSource.boundingBox();
  const targetBounds = await dragTarget.boundingBox();
  expect(sourceBounds).not.toBeNull();
  expect(targetBounds).not.toBeNull();
  await page.mouse.move(sourceBounds!.x + sourceBounds!.width / 2, sourceBounds!.y + sourceBounds!.height / 2);
  await page.mouse.down();
  await page.mouse.move(targetBounds!.x + targetBounds!.width / 2, targetBounds!.y + targetBounds!.height / 2, { steps: 8 });
  await page.mouse.up();
  const sourceAfterMove = page.locator(`[data-game-slot-key="${keyFor(firstSlot)}"] .game-player-drag`);
  await expect(sourceAfterMove).toHaveCount(1);
  await expect(sourceAfterMove).not.toContainText(playerOneName);
  await expect(dragTarget.getByRole('button', { name: `Move ${playerOneName}, Number ${playerOneNumber}` })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel changes' }).click();
  const afterCancel = await h.adminGet(page, request, `${planUrl}?published=true`).then((response) => response.json());
  expect(afterCancel.id).toBe(originalPlan.id);

  await performMove(1, playerOneId, targetSlot);
  await page.getByRole('button', { name: 'Save round 1' }).click();
  const saveAnyway = page.getByRole('button', { name: 'Save anyway' });
  await expect.poll(async () => (await saveAnyway.isVisible()) || (await page.getByText('Revision 2 is now active.').isVisible())).toBe(true);
  if (await saveAnyway.isVisible()) await saveAnyway.click();
  await expect(page.getByText('Revision 2 is now active.')).toBeVisible();
  const afterSwap = await h.adminGet(page, request, `${planUrl}?published=true`).then((response) => response.json());
  expect(afterSwap.id).not.toBe(originalPlan.id);
  expect(afterSwap.slots.find((slot: { round: number; court: number; position: string; team: number }) => keyFor(slot) === keyFor(firstSlot)).registrationId).toBe(targetSlot.registrationId);
  expect(afterSwap.slots.find((slot: { round: number; court: number; position: string; team: number }) => keyFor(slot) === keyFor(targetSlot)).registrationId).toBe(playerOneId);

  const oldRevision = await h.adminGet(page, request, `${planUrl}/revisions/${originalPlan.id}`);
  expect(oldRevision.status()).toBe(200);
  expect((await oldRevision.json()).slots).toEqual(originalPlan.slots);
  const invalidSlots = planRoundInput(afterSwap, 1);
  invalidSlots[1]!.registrationId = invalidSlots[0]!.registrationId;
  const invalid = await h.adminPost(page, request, `${planUrl}/rounds/1/manual`, {
    sourcePlanId: afterSwap.id, slots: invalidSlots, overrideWarnings: true,
  });
  expect(invalid.status()).toBe(422);
  const stale = await h.adminPost(page, request, `${planUrl}/rounds/1/manual`, {
    sourcePlanId: originalPlan.id, slots: planRoundInput(originalPlan, 1), overrideWarnings: true,
  });
  expect(stale.status()).toBe(409);
  expect((await h.adminGet(page, request, `${planUrl}?published=true`).then((response) => response.json())).id).toBe(afterSwap.id);

  await page.getByRole('button', { name: 'Revision history' }).click();
  await page.getByRole('button', { name: 'View revision 1' }).click();
  await expect(page.getByText('Viewing revision 1 — read-only')).toBeVisible();
  await page.getByRole('button', { name: 'Return to active revision' }).click();
  await expect(page.getByText('Active revision 2')).toBeVisible();

  const parentEmail = 'late-parent@example.test';
  await page.goto(`/admin/events/${h.fixtures.mainEventId}/day-of-registration`);
  await page.getByLabel('Player first name').fill('Late Arrival');
  await page.getByLabel('Player last name').fill('Trial');
  await page.getByLabel('Player date of birth').fill('2012-05-04');
  await page.getByLabel('Parent or guardian name').fill('Late Parent');
  await page.getByLabel('Parent or guardian email').fill(parentEmail);
  await page.getByLabel('Parent or guardian mobile').fill('0400000001');
  await page.getByLabel('Member association').selectOption({ label: 'MENA' });
  await page.getByLabel('First position').selectOption('GS');
  await page.locator('#parentAuthorityConfirmed').check();
  await page.getByLabel(/I confirm the player meets these eligibility requirements/).check();
  await page.getByRole('button', { name: 'Send next-step link' }).click();
  await expect(page.getByRole('heading', { name: 'Confirm your email' })).toBeVisible();
  const verificationOutbox = await request.get(`${h.CONTROL_ORIGIN}/__test/outbox?to=${encodeURIComponent(parentEmail)}`).then((response) => response.json());
  const verification = verificationOutbox.messages.find((message: { subject: string }) => message.subject.endsWith('Confirm your Netball Trials email'));
  const verificationLink = verification?.text.match(/https?:\/\/[^\s]+/)?.[0];
  expect(verificationLink).toBeTruthy();
  await page.goto(verificationLink!);
  await page.getByRole('button', { name: 'Confirm email and continue' }).click();
  await expect(page.getByRole('heading', { name: 'Manage registrations' })).toBeVisible();
  const checkoutResponse = page.waitForResponse((candidate) => candidate.request().method() === 'POST' && /\/api\/parent\/registrations\/[^/]+\/checkout$/.test(new URL(candidate.url()).pathname));
  await page.getByRole('button', { name: 'Continue to Checkout' }).click();
  const sessionId = (await (await checkoutResponse).json()).simulationToken as string;
  expect(sessionId).toBeTruthy();
  const pendingRoster = await h.adminGet(page, request, `${eventUrl}/roster`).then((response) => response.json());
  const lateRegistration = pendingRoster.registrations.find((registration: { playerName: string }) => registration.playerName === 'Late Arrival Trial');
  expect(lateRegistration).toMatchObject({ status: 'PENDING', bibNumber: null, checkedInAt: null });
  const pendingGameRoster = await h.adminGet(page, request, `${eventUrl}/game-roster`).then((response) => response.json());
  expect(pendingGameRoster.some((player: { registrationId: string }) => player.registrationId === lateRegistration.id)).toBe(false);
  await page.goto(`/admin/events/${h.fixtures.mainEventId}/games`);
  await expect(page.getByText('Late Arrival Trial')).toHaveCount(0);

  const payment = await request.post(`${h.API_ORIGIN}/api/webhooks/stripe`, {
    headers: { 'stripe-signature': 'ok' },
    data: {
      kind: 'checkout_completed', stripeEventId: 'e2e-late-arrival-payment', registrationId: lateRegistration.id,
      sessionId, amountCents: 3500, currency: 'aud', paymentStatus: 'paid', paymentIntentId: 'pi_e2e_late_arrival',
    },
  });
  expect(payment.status()).toBe(200);
  expect((await payment.json()).status).toBe('ok');
  const paidRoster = await h.adminGet(page, request, `${eventUrl}/roster`).then((response) => response.json());
  expect(paidRoster.registrations.find((registration: { id: string }) => registration.id === lateRegistration.id)).toMatchObject({ status: 'PAID', bibNumber: null, checkedInAt: null });
  const paidGameRoster = await h.adminGet(page, request, `${eventUrl}/game-roster`).then((response) => response.json());
  expect(paidGameRoster.some((player: { registrationId: string }) => player.registrationId === lateRegistration.id)).toBe(false);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Full Game List' })).toBeVisible();
  await expect(page.getByText('Late Arrival Trial')).toHaveCount(0);

  await page.goto(`/admin/events/${h.fixtures.mainEventId}/operations`);
  await h.openEventTool(page, 'Admin check-in');
  await page.getByRole('link', { name: 'Look up by name instead' }).click();
  await page.getByLabel('Player name').fill('Late Arrival Trial');
  await page.getByRole('button', { name: 'Check in' }).click();
  await expect(page.getByText(/Late Arrival Trial, Number 70/)).toBeVisible();
  const checkedInRoster = await h.adminGet(page, request, `${eventUrl}/roster`).then((response) => response.json());
  expect(checkedInRoster.registrations.find((registration: { id: string }) => registration.id === lateRegistration.id)).toMatchObject({ status: 'PAID', bibNumber: 70 });
  const checkedInGameRoster = await h.adminGet(page, request, `${eventUrl}/game-roster`).then((response) => response.json());
  expect(checkedInGameRoster).toContainEqual(expect.objectContaining({ registrationId: lateRegistration.id, playerName: 'Late Arrival Trial', bibNumber: 70 }));

  await page.goto(`/admin/events/${h.fixtures.mainEventId}/games`);
  await expect(page.getByText('Late Arrival Trial')).toBeVisible();
  const beforeSubstitution = await h.adminGet(page, request, `${planUrl}?published=true`).then((response) => response.json());
  const lateTarget = beforeSubstitution.slots.find((slot: { round: number; position: string; registrationId: string }) => slot.round === 2 && slot.position !== 'GS' && slot.registrationId !== playerOneId);
  expect(lateTarget).toBeTruthy();
  await performMove(2, lateRegistration.id, lateTarget);
  await page.getByRole('button', { name: 'Save round 2' }).click();
  await expect(page.getByRole('alert')).toContainText('Late Arrival Trial is not opted in to');
  await page.getByRole('button', { name: 'Save anyway' }).click();
  await expect(page.getByText('Revision 3 is now active.')).toBeVisible();
  const beforeRebuild = await h.adminGet(page, request, `${planUrl}?published=true`).then((response) => response.json());
  const playerOneBefore = (await h.adminGet(page, request, `${eventUrl}/roster`).then((response) => response.json())).registrations.find((registration: { id: string }) => registration.id === playerOneId);

  await h.openRosterChanges(page);
  await page.getByRole('button', { name: 'Remove early leaver' }).click();
  await page.getByLabel('Remove future assignments from round').selectOption('2');
  await page.getByLabel(`Remove ${playerOneName} from round 2 onward`).check();
  await page.getByRole('button', { name: 'Rebuild fixtures from round' }).click();
  await expect(page.getByText('Draft revision 4 is ready for review.')).toBeVisible();
  const activeDuringDraft = await h.adminGet(page, request, `${planUrl}?published=true`).then((response) => response.json());
  const draft = await h.adminGet(page, request, planUrl).then((response) => response.json());
  expect(activeDuringDraft.id).toBe(beforeRebuild.id);
  expect(draft.status).toBe('DRAFT');
  const roundOneSignature = (plan: { slots: Array<{ round: number; court: number; position: string; team: number; registrationId: string }> }) =>
    plan.slots.filter((slot) => slot.round === 1).map((slot) => `${slot.court}:${slot.position}:${slot.team}:${slot.registrationId}`).sort();
  expect(roundOneSignature(draft)).toEqual(roundOneSignature(beforeRebuild));
  expect(draft.slots.some((slot: { round: number; registrationId: string }) => slot.round === 2 && slot.registrationId === playerOneId)).toBe(false);
  await page.getByRole('link', { name: 'Review draft in Plan Rounds' }).click();
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(page.locator('p').filter({ hasText: /^Published revision 4/ })).toBeVisible();

  const finalPlan = await h.adminGet(page, request, `${planUrl}?published=true`).then((response) => response.json());
  expect(finalPlan.id).toBe(draft.id);
  expect(finalPlan.players.find((player: { registrationId: string }) => player.registrationId === playerOneId)?.active).toBe(false);
  expect(finalPlan.slots.some((slot: { round: number; registrationId: string }) => slot.round === 1 && slot.registrationId === playerOneId)).toBe(true);
  expect(finalPlan.slots.some((slot: { round: number; registrationId: string }) => slot.round >= 2 && slot.registrationId === playerOneId)).toBe(false);
  const playerOneAfter = (await h.adminGet(page, request, `${eventUrl}/roster`).then((response) => response.json())).registrations.find((registration: { id: string }) => registration.id === playerOneId);
  expect(playerOneAfter).toMatchObject({ status: 'PAID', bibNumber: playerOneNumber, checkedInAt: playerOneBefore.checkedInAt });
  expect((await h.adminGet(page, request, `${planUrl}/revisions/${originalPlan.id}`).then((response) => response.json())).slots).toEqual(originalPlan.slots);
  expect((await h.adminGet(page, request, `${planUrl}/revisions/${beforeRebuild.id}`).then((response) => response.json())).slots).toEqual(beforeRebuild.slots);

  await page.goto(`/admin/events/${h.fixtures.mainEventId}/games`);
  const reportRoster = JSON.stringify(await h.adminGet(page, request, `${eventUrl}/game-roster`).then((response) => response.json()));
  expect(reportRoster).not.toMatch(/parentEmail|parentName|amountCents|paymentIntentId|checkoutSessionId/i);
  expect(JSON.stringify(finalPlan)).not.toMatch(/parentEmail|parentName|parentMobile|amountCents|paymentIntentId|checkoutSessionId/i);
  await h.openEventTool(page, 'Player Statistics');
  await expect(page.getByRole('heading', { name: 'Player Statistics', level: 1 })).toBeVisible();
  const statistics = page.getByRole('table', { name: 'Player Statistics' });
  await expect(statistics).toBeVisible();
  const statisticsSearch = page.getByLabel('Find player or Number');
  await statisticsSearch.fill(playerOneName);
  const earlyStats = statistics.getByRole('row', { name: new RegExp(playerOneName) });
  expect((await earlyStats.getByRole('cell').allTextContents()).slice(0, 2)).toEqual([String(playerOneNumber), '1']);
  const lateGameCount = finalPlan.slots.filter((slot: { registrationId: string }) => slot.registrationId === lateRegistration.id).length;
  expect(lateGameCount).toBeGreaterThan(0);
  await statisticsSearch.fill('Late Arrival Trial');
  const lateStats = statistics.getByRole('row', { name: /Late Arrival Trial/ });
  expect((await lateStats.getByRole('cell').allTextContents()).slice(0, 2)).toEqual(['70', String(lateGameCount)]);
  await statisticsSearch.fill('');
  expect(await statistics.innerText()).not.toMatch(/late-parent@example\.test|parent\d+@example\.test|amount|payment/i);
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await h.expectAccessible(page);
  }

  await h.openEventTool(page, 'Player Reference');
  await expect(page.getByRole('heading', { name: 'Player Reference', level: 1 })).toBeVisible();
  const reference = page.getByRole('table', { name: 'Player Reference' });
  await expect(reference).toBeVisible();
  const referenceSearch = page.getByLabel('Find player or Number');
  await referenceSearch.fill(playerOneName);
  const earlyReference = await reference.getByRole('row', { name: new RegExp(playerOneName) }).getByRole('cell').allTextContents();
  await referenceSearch.fill('Late Arrival Trial');
  const lateReference = await reference.getByRole('row', { name: /Late Arrival Trial/ }).getByRole('cell').allTextContents();
  await referenceSearch.fill('');
  expect(earlyReference[0]).toBe(String(playerOneNumber));
  expect(earlyReference.slice(2)).toEqual(Array.from({ length: finalPlan.rounds - 1 }, () => 'Not playing'));
  expect(lateReference[0]).toBe('70');
  expect(lateReference[1]).toBe('Not playing');
  const lateAssignments = lateReference.slice(2).filter((cell: string) => cell !== 'Not playing');
  expect(lateAssignments.length).toBeGreaterThan(0);
  expect(lateAssignments.every((cell: string) => /Court \d, .* — (White|Black|Grey|Orange)/.test(cell))).toBe(true);
  for (const color of ['White', 'Black', 'Grey', 'Orange']) await expect(reference).toContainText(color);
  expect(await reference.innerText()).not.toMatch(/late-parent@example\.test|parent\d+@example\.test|amount|payment/i);
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await h.expectAccessible(page);
  }
  expect(externalRequests).toEqual([]);
});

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
  await page.getByRole('button', { name: 'Regenerate suffix' }).click();
  await expect(page.getByText(/Draft revision 2/)).toBeVisible();
  const draftResponse = await h.adminGet(page, request, `${h.API_ORIGIN}/api/admin/events/${h.fixtures.mainEventId}/plan`);
  expect(draftResponse.status()).toBe(200);
  const draft = await draftResponse.json();
  const prefix = (plan: { slots: Array<{ round: number; court: number; position: string; team: number; registrationId: string }> }) =>
    plan.slots.filter((slot) => slot.round === 1).map(({ round, court, position, team, registrationId }) => ({ round, court, position, team, registrationId })).sort((a, b) => `${a.court}:${a.position}:${a.team}`.localeCompare(`${b.court}:${b.position}:${b.team}`));
  expect(prefix(draft)).toEqual(prefix(publishedBefore));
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
  await page.getByRole('link', { name: 'Download Blank Sheet' }).click();
  await expect(page.getByRole('heading', { name: 'Blank game sheet' })).toBeVisible();
  await expect(page.locator('.sheet-preview .sheet')).toHaveCount(1);
  const blankText = await page.locator('.sheet-preview').innerText();
  for (const value of ['E2E 15/U Ladies', '2027-09-12', 'Round:', 'Court:', 'Team A color:', 'Team B color:', 'GS', 'GA', 'WA', 'C', 'WD', 'GD', 'GK', 'Number', 'Player', 'Rating', 'Notes/Feedback']) expect(blankText).toContain(value);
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
