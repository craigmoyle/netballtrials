import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { prisma } from '../db';
import { resetDb } from './helpers/db';
import { eventFixture, registrationFixture } from './helpers/fixtures';

const foundation = readFileSync(new URL('../../prisma/migrations/20261127100000_trials_persistence_foundation/migration.sql', import.meta.url), 'utf8');
const attentionAudit = readFileSync(new URL('../../prisma/migrations/20261127110000_attention_audit_foundation/migration.sql', import.meta.url), 'utf8');

it('normalises legacy parent and association rows for exact lookups', async () => {
  await resetDb();
  const { id: eventId } = await prisma.event.create({ data: eventFixture() });
  const email = ' Parent_One@Example.TEST ';
  const expiresAt = new Date(Date.now() + 60_000);
  await prisma.registration.create({ data: registrationFixture(eventId, { parentEmail: email }) });
  await prisma.parentAccessToken.create({ data: { email, newEmail: ' Next@Example.TEST ', expiresAt, purpose: 'EMAIL_CHANGE', tokenHash: 'change' } });
  await prisma.parentAccessSession.create({ data: { email, expiresAt, tokenHash: 'session' } });
  await prisma.emailLog.create({ data: { eventId, batchId: 'legacy', idempotencyKey: 'legacy', to: email, subject: 'Test', body: 'Test', kind: 'checkout' } });
  await prisma.memberAssociation.create({ data: { name: 'MENA', primaryContactName: 'Anne', primaryContactEmail: email } });
  for (const name of ['20261130090000_lowercase_parent_emails', '20261223090000_lowercase_association_contacts']) {
    const sql = readFileSync(new URL(`../../prisma/migrations/${name}/migration.sql`, import.meta.url), 'utf8');
    for (const statement of sql.split(';').filter((part) => part.trim())) await prisma.$executeRawUnsafe(statement);
  }
  const normalized = 'parent_one@example.test';
  expect(await prisma.registration.count({ where: { parentEmail: normalized } })).toBe(1);
  expect(await prisma.parentAccessToken.count({ where: { email: normalized, newEmail: 'next@example.test' } })).toBe(1);
  expect(await prisma.parentAccessSession.count({ where: { email: normalized } })).toBe(1);
  expect(await prisma.emailLog.count({ where: { to: normalized } })).toBe(1);
  expect(await prisma.memberAssociation.count({ where: { primaryContactEmail: normalized } })).toBe(1);
});

describe('trial persistence migration shape', () => {
  it('removes the event deadline default after backfill and protects policy snapshots', () => {
    const backfill = foundation.indexOf('UPDATE "Event"');
    const dropDefault = foundation.indexOf('ALTER TABLE "Event" ALTER COLUMN "registrationClosesAt" DROP DEFAULT');
    expect(backfill).toBeGreaterThanOrEqual(0);
    expect(dropDefault).toBeGreaterThan(backfill);
    expect(foundation).toContain('"policyDocumentBytes" BYTEA');
    expect(foundation).toContain('"policyDocumentHash" TEXT');
    expect(foundation).toContain('REFERENCES "EventPolicySnapshot"("id") ON DELETE RESTRICT');
  });

  it('keeps legacy roster snapshots free of guardian PII and date of birth', () => {
    const rosterInsert = foundation.slice(
      foundation.indexOf('INSERT INTO "RosterSnapshot"'),
      foundation.indexOf('CREATE TABLE "AuditEvent"'),
    );
    expect(rosterInsert).not.toMatch(/dateOfBirth|parentName|parentEmail|parentMobile/);
    expect(rosterInsert).toMatch(/playerFirstName/);
    expect(rosterInsert).toMatch(/bibNumber/);
  });

  it('preserves audit actors and registration removal invariants', () => {
    expect(foundation).toContain('"actorEmailSnapshot" TEXT');
    expect(foundation).toContain('CREATE TRIGGER "AuditEvent_capture_actor_email_trigger"');
    expect(foundation).toContain('"Registration_removalReason_check"');
    expect(foundation).toContain('"Registration_other_removal_note_check"');
    expect(foundation).toContain('"Registration_duplicate_removal_check"');
  });

  it('nulls registration review links and recreates a non-null partial unique index', () => {
    expect(attentionAudit).toContain('ON DELETE SET NULL');
    expect(attentionAudit).toContain('ON "ReviewItem"("registrationId", "reason")');
    expect(attentionAudit).toContain('WHERE "registrationId" IS NOT NULL');
  });
});
