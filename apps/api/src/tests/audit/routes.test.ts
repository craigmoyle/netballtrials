import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { prisma } from '../../db';
import { resetDb } from '../helpers/db';
import { signInAsNewAdmin } from '../helpers/auth';
import { eventFixture } from '../helpers/fixtures';

const app = createApp();
let cookie: string;

beforeEach(async () => {
  await resetDb();
  cookie = await signInAsNewAdmin(app, 'audit@example.test');
});

describe('club audit log', () => {
  it('lists attributable events across events and filters by event', async () => {
    const first = await prisma.event.create({ data: eventFixture({ name: 'First trial' }) });
    const second = await prisma.event.create({ data: eventFixture({ name: 'Second trial' }) });
    await prisma.auditEvent.createMany({ data: [
      { eventId: first.id, actorType: 'ADMIN', action: 'EVENT_OPENED', entityType: 'Event', entityId: first.id, actorEmailSnapshot: 'audit@example.test', createdAt: new Date('2026-09-01T01:00:00.000Z') },
      { eventId: second.id, actorType: 'SYSTEM', action: 'PLAN_GENERATED', entityType: 'RoundPlan', entityId: 'plan-2', createdAt: new Date('2026-09-02T01:00:00.000Z') },
      { eventId: null, actorType: 'ADMIN', action: 'ADMIN_INVITED', entityType: 'StaffUser', entityId: 'staff-1', createdAt: new Date('2026-09-03T01:00:00.000Z') },
    ] });

    const all = await app.inject({ method: 'GET', url: '/api/admin/audit-log', cookies: { nt_session: cookie } });
    expect(all.statusCode).toBe(200);
    expect(all.json().records).toHaveLength(3);
    expect(all.json().records[0]).toMatchObject({ eventName: 'Club administration', action: 'ADMIN_INVITED' });
    expect(all.json().records[1]).toMatchObject({ eventName: 'Second trial', actorType: 'SYSTEM' });

    const filtered = await app.inject({ method: 'GET', url: `/api/admin/audit-log?eventId=${first.id}`, cookies: { nt_session: cookie } });
    expect(filtered.json().records).toEqual([expect.objectContaining({ eventId: first.id, eventName: 'First trial', actorEmail: 'audit@example.test' })]);
  });

  it('shows the acting Admin\'s email even when no snapshot was stored', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    const admin = await prisma.staffUser.findFirstOrThrow({ where: { email: 'audit@example.test' } });
    await prisma.auditEvent.create({ data: { eventId: event.id, actorType: 'ADMIN', actorUserId: admin.id, action: 'EVENT_OPENED', entityType: 'Event', entityId: event.id } });
    const response = await app.inject({ method: 'GET', url: `/api/admin/audit-log?eventId=${event.id}`, cookies: { nt_session: cookie } });
    expect(response.json().records).toEqual([expect.objectContaining({ actorEmail: 'audit@example.test' })]);
  });

  it('pages back through older entries without gaps or repeats', async () => {
    const event = await prisma.event.create({ data: eventFixture() });
    // The same time for every entry, so order falls back to the id.
    await prisma.auditEvent.createMany({ data: Array.from({ length: 5 }, (_, index) => ({ eventId: event.id, action: `A${index}`, entityType: 'Event', entityId: event.id, createdAt: new Date('2026-09-01T00:00:00Z') })) });
    const seen: string[] = [];
    let before = '';
    for (const more of [true, true, false]) {
      const page = (await app.inject({ method: 'GET', url: `/api/admin/audit-log?eventId=${event.id}&limit=2${before ? `&before=${before}` : ''}`, cookies: { nt_session: cookie } })).json();
      expect(page.hasMore).toBe(more);
      seen.push(...page.records.map((record: { action: string }) => record.action));
      before = page.records.at(-1).id;
    }
    expect(seen.sort()).toEqual(['A0', 'A1', 'A2', 'A3', 'A4']);
  });

  it('requires Admin access', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/admin/audit-log' });
    expect(response.statusCode).toBe(401);
  });
});
