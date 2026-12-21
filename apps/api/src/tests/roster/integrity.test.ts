import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../db';
import { resetDb } from '../helpers/db';
import { eventFixture, registrationFixture } from '../helpers/fixtures';
import { correctRegistration, markRegistrationDuplicate, removeFromRoster, RosterCorrectionError, RosterMutationError } from '../../roster/service';
import { appendRosterSnapshot } from '../../roster/snapshots';

beforeEach(resetDb);

async function admin() {
  return prisma.staffUser.create({ data: { email: 'integrity-admin@example.test' } });
}

describe('database guards', () => {
  it('never repeats a Number within an event, but lets two events and unassigned players share', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    const other = await prisma.event.create({ data: eventFixture() });
    await prisma.registration.create({ data: registrationFixture(event.id, { status: 'PAID', bibNumber: 5 }) });
    await expect(prisma.registration.create({ data: registrationFixture(event.id, {
      status: 'PAID', bibNumber: 5, playerFirstName: 'Grace', playerNameNormalized: 'grace hopper',
    }) })).rejects.toMatchObject({ code: 'P2002' });
    await prisma.registration.create({ data: registrationFixture(other.id, { status: 'PAID', bibNumber: 5 }) });
    await prisma.registration.create({ data: registrationFixture(event.id, { status: 'PENDING', bibNumber: null, playerFirstName: 'A', playerNameNormalized: 'a lovelace' }) });
    await prisma.registration.create({ data: registrationFixture(event.id, { status: 'PENDING', bibNumber: null, playerFirstName: 'B', playerNameNormalized: 'b lovelace' }) });
  });

  it('keeps roster snapshots append-only except for the retention scrub', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    const snapshot = await prisma.rosterSnapshot.create({ data: { eventId: event.id, revision: 1, data: { registrations: [{ id: 'r1' }] } } });
    await expect(prisma.rosterSnapshot.update({ where: { id: snapshot.id }, data: { data: { registrations: [] } } })).rejects.toThrow(/append-only/);
    await expect(prisma.rosterSnapshot.update({ where: { id: snapshot.id }, data: { revision: 2 } })).rejects.toThrow(/append-only/);
    await prisma.rosterSnapshot.update({ where: { id: snapshot.id }, data: { data: { scrubbed: true } } });
    expect(await prisma.rosterSnapshot.findUniqueOrThrow({ where: { id: snapshot.id } })).toMatchObject({ data: { scrubbed: true } });
  });
});

describe('roster corrections', () => {
  it('appends a snapshot revision when a checked-in player changes association, but not for a date of birth', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    await prisma.memberAssociation.createMany({ data: [{ name: 'MENA' }, { name: 'Ariels' }] });
    const player = await prisma.registration.create({ data: registrationFixture(event.id, { status: 'PAID', memberAssociation: 'MENA', checkedInAt: new Date(), bibNumber: 1 }) });
    await appendRosterSnapshot(prisma as never, event.id);
    expect(await prisma.rosterSnapshot.count({ where: { eventId: event.id } })).toBe(1);

    await correctRegistration(prisma, event.id, player.id, { dateOfBirth: '2012-05-05' }, new Date('2027-09-01T00:00:00Z'));
    expect(await prisma.rosterSnapshot.count({ where: { eventId: event.id } })).toBe(1);

    await correctRegistration(prisma, event.id, player.id, { memberAssociation: 'Ariels' }, new Date('2027-09-01T00:00:00Z'));
    const latest = await prisma.rosterSnapshot.findFirstOrThrow({ where: { eventId: event.id }, orderBy: { revision: 'desc' } });
    expect(latest.revision).toBe(2);
    expect(JSON.stringify(latest.data)).toContain('Ariels');
  });

  it('lets an association-only correction proceed for a flagged player without clearing the age flag', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    await prisma.memberAssociation.create({ data: { name: 'Ariels' } });
    const flagged = await prisma.registration.create({ data: registrationFixture(event.id, {
      status: 'PAID', ageFlagged: true, dateOfBirth: new Date('2000-01-01T00:00:00.000Z'),
    }) });
    const updated = await correctRegistration(prisma, event.id, flagged.id, { memberAssociation: 'Ariels' });
    expect(updated.memberAssociation).toBe('Ariels');
    expect(await prisma.registration.findUniqueOrThrow({ where: { id: flagged.id } })).toMatchObject({ ageFlagged: true });
    await expect(correctRegistration(prisma, event.id, flagged.id, { dateOfBirth: '2000-01-01' }))
      .rejects.toBeInstanceOf(RosterCorrectionError);
  });
});

describe('retention cutoff', () => {
  it('refuses to remove or mark a duplicate once the event is past retention', async () => {
    const oldEvent = await prisma.event.create({ data: eventFixture({ eventDate: new Date('2021-09-12T00:00:00.000Z') }) });
    const retained = await prisma.registration.create({ data: registrationFixture(oldEvent.id, { status: 'PAID' }) });
    const other = await prisma.registration.create({ data: registrationFixture(oldEvent.id, {
      status: 'EXPIRED', playerNameNormalized: retained.playerNameNormalized, dateOfBirth: retained.dateOfBirth,
    }) });
    const actor = await admin();
    await expect(removeFromRoster(prisma, oldEvent.id, retained.id, { reason: 'Unable to attend', note: null }, actor.id, new Date('2026-12-21T00:00:00Z')))
      .rejects.toBeInstanceOf(RosterMutationError);
    await expect(markRegistrationDuplicate(prisma, oldEvent.id, other.id, retained.id, { note: null }, actor.id, new Date('2026-12-21T00:00:00Z')))
      .rejects.toBeInstanceOf(RosterMutationError);
    expect((await prisma.registration.findUniqueOrThrow({ where: { id: retained.id } })).status).toBe('PAID');
  });
});
