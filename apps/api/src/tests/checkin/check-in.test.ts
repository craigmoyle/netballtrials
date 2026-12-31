import { describe, it, expect, beforeEach } from 'vitest';
import { createApp } from '../../app';
import { prisma } from '../../db';
import { normalizePlayerName } from '../../registrations/eligibility';
import { resetDb } from '../helpers/db';
import { eventFixture, registrationFixture } from '../helpers/fixtures';
import { hashPin } from '../../checkin/pin';
import { closeCheckIn, manualCheckIn, setCheckInPin } from '../../checkin/service';
import { withdrawPlayer } from '../helpers/roster';
import { ensureReviewItems, listReviewQueue } from '../../review/service';

let app: ReturnType<typeof createApp>;
let cookie: string;
let eventId: string;

const header = { 'x-test-now': '2026-09-12T00:00:00.000Z' };

beforeEach(async () => {
  await resetDb();
  const event = await prisma.event.create({ data: { ...eventFixture(), checkInPinHash: await hashPin('482193') } });
  eventId = event.id;
  app = createApp();
  const opened = await app.inject({ method: 'POST', url: '/api/check-in/session', payload: { eventId, pin: '482193' }, headers: header });
  cookie = opened.cookies.find((c) => c.name === 'nt_checkin')!.value;
});

async function paid(token: string, overrides: Record<string, unknown> = {}) {
  return prisma.registration.create({ data: { ...registrationFixture(eventId), status: 'PAID', qrToken: token, ...overrides } });
}

describe('check-in', () => {
  it('checks a paid player in and assigns the next bib', async () => {
    await paid('t'.repeat(43));
    const res = await app.inject({ method: 'POST', url: '/api/check-in/scan', payload: { token: 't'.repeat(43) }, cookies: { nt_checkin: cookie }, headers: header });
    expect(res.json().result).toBe('checked_in');
    expect(res.json().registrationId).toBeTruthy();
    expect(res.json().bibNumber).toBe(1);
  });
  it('does not allocate bib gaps for simultaneous duplicate scans', async () => {
    const registration = await paid('c'.repeat(43));
    const responses = await Promise.all([1, 2].map(() => app.inject({
      method: 'POST', url: '/api/check-in/scan', payload: { token: 'c'.repeat(43) },
      cookies: { nt_checkin: cookie }, headers: header,
    })));
    expect(responses.map((response) => response.json().result).sort()).toEqual(['already', 'checked_in']);
    expect(responses.map((response) => response.json().bibNumber)).toEqual([1, 1]);
    expect((await prisma.registration.findUniqueOrThrow({ where: { id: registration.id } })).bibNumber).toBe(1);
    expect((await prisma.event.findUniqueOrThrow({ where: { id: eventId } })).nextBibNumber).toBe(2);
  });

  it('rechecks paid status inside the attendance transaction after withdrawal', async () => {
    const registration = await paid('r'.repeat(43));
    const racingPrisma = {
      event: prisma.event,
      $transaction: prisma.$transaction.bind(prisma),
      registration: {
        findFirst: async (args: any) => {
          const stale = await prisma.registration.findFirst(args);
          await withdrawPlayer(eventId, registration.id);
          return stale;
        },
        findUnique: prisma.registration.findUnique.bind(prisma.registration),
        updateMany: prisma.registration.updateMany.bind(prisma.registration),
      },
    };
    const result = await manualCheckIn(racingPrisma as any, eventId, registration.id, 'Volunteer', new Date('2026-09-12T00:00:00.000Z'), cookie);
    expect(result?.result).toBe('refused');
    const after = await prisma.registration.findUniqueOrThrow({ where: { id: registration.id } });
    expect(after.status).toBe('WITHDRAWN');
    expect(after.checkedInAt).toBeNull();
    expect(after.bibNumber).toBeNull();
  });

  it('leaves a player removed whichever of a check-in and a removal lands first', async () => {
    const registration = await paid('w'.repeat(43));
    const [checkIn] = await Promise.all([
      app.inject({ method: 'POST', url: `/api/check-in/registrations/${registration.id}`, cookies: { nt_checkin: cookie }, headers: header }),
      withdrawPlayer(eventId, registration.id),
    ]);
    const after = await prisma.registration.findUniqueOrThrow({ where: { id: registration.id } });
    expect(after.status).toBe('WITHDRAWN');
    // Attendance is kept only if the volunteer was told the check-in worked.
    expect(checkIn.statusCode, checkIn.body).toBe(200);
    const arrivedFirst = checkIn.json().result === 'checked_in';
    if (!arrivedFirst) expect(checkIn.json()).toMatchObject({ result: 'refused', reason: 'not_paid' });
    expect(after.checkedInAt !== null).toBe(arrivedFirst);
    expect(after.bibNumber).toBe(arrivedFirst ? 1 : null);
  });

  it('revokes existing sessions when the event PIN is cleared or rotated', async () => {
    await setCheckInPin(prisma, eventId, null, new Date());
    const response = await app.inject({ method: 'GET', url: '/api/check-in/session', cookies: { nt_checkin: cookie }, headers: header });
    expect(response.statusCode).toBe(401);
  });

  it('revokes existing sessions when check-in is closed', async () => {
    await closeCheckIn(prisma, eventId, new Date('2026-09-12T00:00:00.000Z'));
    const response = await app.inject({ method: 'POST', url: '/api/check-in/scan', payload: { token: 'x'.repeat(43) }, cookies: { nt_checkin: cookie }, headers: header });
    expect(response.statusCode).toBe(401);
  });

  it('never checks in a paid legacy age-flagged player, even after review is resolved', async () => {
    const registration = await paid('f'.repeat(43), { ageFlagged: true });
    await ensureReviewItems(prisma, eventId);
    const item = (await listReviewQueue(prisma, eventId))[0];
    await prisma.reviewItem.update({ where: { id: item.id }, data: { resolvedAt: new Date(), note: 'Reviewed' } });

    const response = await app.inject({ method: 'POST', url: '/api/check-in/scan', payload: { token: 'f'.repeat(43) }, cookies: { nt_checkin: cookie }, headers: header });

    expect(response.json()).toMatchObject({ result: 'refused', reason: 'ineligible', referToCommittee: true });
    expect(await prisma.registration.findUniqueOrThrow({ where: { id: registration.id } })).toMatchObject({ checkedInAt: null, bibNumber: null });
    const lookup = await app.inject({ method: 'POST', url: '/api/check-in/lookup', payload: { q: 'love' }, cookies: { nt_checkin: cookie }, headers: header });
    expect(lookup.json()).toEqual([]);
  });

  it('does not refer a withdrawn flagged registration but keeps its review item open', async () => {
    const registration = await paid('d'.repeat(43), { ageFlagged: true });
    await ensureReviewItems(prisma, eventId);
    expect(await listReviewQueue(prisma, eventId)).toHaveLength(1);
    await withdrawPlayer(eventId, registration.id);
    const result = await manualCheckIn(prisma, eventId, registration.id, 'Volunteer', new Date('2026-09-12T00:00:00Z'), cookie);
    expect(result).toMatchObject({ result: 'refused', reason: 'not_paid', referToCommittee: false });
    expect(await listReviewQueue(prisma, eventId)).toHaveLength(1);
  });

  it('is idempotent for a second scan', async () => {
    await paid('t'.repeat(43));
    await app.inject({ method: 'POST', url: '/api/check-in/scan', payload: { token: 't'.repeat(43) }, cookies: { nt_checkin: cookie }, headers: header });
    const again = await app.inject({ method: 'POST', url: '/api/check-in/scan', payload: { token: 't'.repeat(43) }, cookies: { nt_checkin: cookie }, headers: header });
    expect(again.json().result).toBe('already');
    expect(again.json().bibNumber).toBe(1);
  });
  it('refuses an unpaid registration', async () => {
    await prisma.registration.create({ data: { ...registrationFixture(eventId), status: 'PENDING', qrToken: 'p'.repeat(43) } });
    const res = await app.inject({ method: 'POST', url: '/api/check-in/scan', payload: { token: 'p'.repeat(43) }, cookies: { nt_checkin: cookie }, headers: header });
    expect(res.json()).toMatchObject({ result: 'refused', reason: 'not_paid' });
  });
  it('refuses an unknown token', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/check-in/scan', payload: { token: 'z'.repeat(43) }, cookies: { nt_checkin: cookie }, headers: header });
    expect(res.json()).toMatchObject({ result: 'refused', reason: 'unknown' });
  });
  it('refuses a review-flagged registration without leaking detail', async () => {
    await paid('t'.repeat(43), { ageFlagged: true });
    const res = await app.inject({ method: 'POST', url: '/api/check-in/scan', payload: { token: 't'.repeat(43) }, cookies: { nt_checkin: cookie }, headers: header });
    expect(res.json()).toMatchObject({ result: 'refused', reason: 'ineligible', referToCommittee: true });
    expect(JSON.stringify(res.json())).not.toContain('age');
  });
  it('finds a paid registration by partial, differently cased name', async () => {
    await paid('t'.repeat(43));
    const res = await app.inject({ method: 'POST', url: '/api/check-in/lookup', payload: { q: 'LOVE' }, cookies: { nt_checkin: cookie }, headers: header });
    expect(res.json()).toHaveLength(1);
    expect(res.json()[0].playerName).toBe('Ada Lovelace');
  });
  it.each(["O'Brien", 'o’brien', 'obrien', 'Zoë', 'Mary-Jane'])('finds a name typed as %s', async (q) => {
    await paid('n'.repeat(43), { playerFirstName: 'Zoë Mary-Jane', playerLastName: 'O’Brien', playerNameNormalized: normalizePlayerName('Zoë Mary-Jane', 'O’Brien') });
    const res = await app.inject({ method: 'POST', url: '/api/check-in/lookup', payload: { q }, cookies: { nt_checkin: cookie }, headers: header });
    expect(res.json()).toHaveLength(1);
  });
  it('lists nobody when a search has fewer than two letters', async () => {
    await paid('n'.repeat(43));
    const res = await app.inject({ method: 'POST', url: '/api/check-in/lookup', payload: { q: "''-" }, cookies: { nt_checkin: cookie }, headers: header });
    expect(res.json()).toEqual([]);
  });
  it('undoes a check-in', async () => {
    const reg = await paid('t'.repeat(43));
    await app.inject({ method: 'POST', url: `/api/check-in/registrations/${reg.id}`, cookies: { nt_checkin: cookie }, headers: header });
    const undo = await app.inject({ method: 'POST', url: `/api/check-in/registrations/${reg.id}/undo`, cookies: { nt_checkin: cookie }, headers: header });
    expect(undo.statusCode).toBe(204);
    expect((await prisma.registration.findUnique({ where: { id: reg.id } }))?.checkedInAt).toBeNull();
  });
  it('keeps the same bib number when a check-in is undone and redone', async () => {
    const first = await paid('a'.repeat(43));
    const second = await paid('b'.repeat(43), { playerFirstName: 'Bea', playerNameNormalized: 'bea lovelace' });
    const checkIn = (id: string) => app.inject({ method: 'POST', url: `/api/check-in/registrations/${id}`, cookies: { nt_checkin: cookie }, headers: header });
    expect((await checkIn(first.id)).json().bibNumber).toBe(1);
    expect((await checkIn(second.id)).json().bibNumber).toBe(2);
    const undo = await app.inject({ method: 'POST', url: `/api/check-in/registrations/${first.id}/undo`, cookies: { nt_checkin: cookie }, headers: header });
    expect(undo.statusCode).toBe(204);
    const undone = await prisma.registration.findUniqueOrThrow({ where: { id: first.id } });
    expect(undone).toMatchObject({ checkedInAt: null, checkedInBy: null, bibNumber: 1 });
    const lookup = await app.inject({ method: 'POST', url: '/api/check-in/lookup', payload: { q: 'ada' }, cookies: { nt_checkin: cookie }, headers: header });
    expect(lookup.json().find((row: { id: string }) => row.id === first.id)).toMatchObject({ checkedIn: false, bibNumber: null });

    const redo = await checkIn(first.id);
    expect(redo.json()).toMatchObject({ result: 'checked_in', bibNumber: 1 });
    expect((await prisma.event.findUniqueOrThrow({ where: { id: eventId } })).nextBibNumber).toBe(3);
    expect((await checkIn((await paid('c'.repeat(43), { playerFirstName: 'Cy', playerNameNormalized: 'cy lovelace' })).id)).json().bibNumber).toBe(3);
  });
  it('caps the volunteer label at 40 trimmed characters', async () => {
    const reg = await paid('l'.repeat(43));
    await app.inject({
      method: 'POST', url: `/api/check-in/registrations/${reg.id}`, cookies: { nt_checkin: cookie },
      headers: { ...header, 'x-checkin-label': `   ${'V'.repeat(100)}   ` },
    });
    expect((await prisma.registration.findUniqueOrThrow({ where: { id: reg.id } })).checkedInBy).toBe('V'.repeat(40));
    const blank = await paid('m'.repeat(43), { playerFirstName: 'Bea', playerNameNormalized: 'bea lovelace' });
    await app.inject({
      method: 'POST', url: `/api/check-in/registrations/${blank.id}`, cookies: { nt_checkin: cookie },
      headers: { ...header, 'x-checkin-label': '    ' },
    });
    expect((await prisma.registration.findUniqueOrThrow({ where: { id: blank.id } })).checkedInBy).toBe('Volunteer');
  });
  it('requires a check-in session', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/check-in/lookup', payload: { q: 'a' } });
    expect(res.statusCode).toBe(401);
  });
});
