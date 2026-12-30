import type { PrismaClient } from '@prisma/client';
import { melbourneDateKey, type PublicTrialDTO } from '@netball-trials/types';
import { DEFAULT_POLICY_URL, policySnapshotUrl } from '../policy';
import { isPastRetentionCutoff } from '../retention/service';
import { qrDataUrl } from '../registrations/qr';
import { buildTrialCalendar } from '../registrations/calendar';

export type PublicEvent = {
  id: string;
  name: string;
  division: string;
  section: string;
  eventDate: string;
  venue: string;
  gameStartTime: string;
  startTime: string;
  competitionYear: number;
  registrationFeeCents: number;
  currency: string;
  policyUrl: string | null;
  minAge: number;
  maxAge: number;
  courts: number;
  status: string;
  registrationClosesAt: string;
  registrationClosedAt: string | null;
};

export type PublicTicket = {
  playerName: string;
  qrCode: string;
  event: { name: string; eventDate: string; venue: string; startTime: string; gameStartTime: string };
  bibNumber: number | null;
};

export async function listPublicEvents(prisma: PrismaClient): Promise<PublicTrialDTO[]> {
  const today = new Date(`${melbourneDateKey(new Date())}T00:00:00.000Z`);
  const events = await prisma.event.findMany({
    where: { eventDate: { gte: today }, status: { in: ['OPEN', 'CLOSED'] } },
    orderBy: [{ eventDate: 'asc' }, { name: 'asc' }],
    select: {
      id: true, name: true, division: true, section: true, eventDate: true, venue: true,
      startTime: true, gameStartTime: true, registrationFeeCents: true, status: true,
      registrationClosesAt: true, registrationClosedAt: true,
    },
  });
  return events.map((event) => ({
    ...event,
    eventDate: event.eventDate.toISOString(),
    currency: 'aud',
    status: event.status as PublicTrialDTO['status'],
    registrationClosesAt: event.registrationClosesAt.toISOString(),
    registrationClosedAt: event.registrationClosedAt?.toISOString() ?? null,
  }));
}

const TICKET_VISIBLE_DAYS_AFTER_EVENT = 7;

/** Ticket pages name the player, so they stop a week after the trial. */
export function isTicketExpired(eventDate: Date, now: Date): boolean {
  const lastDay = new Date(eventDate.getTime() + TICKET_VISIBLE_DAYS_AFTER_EVENT * 86_400_000);
  return melbourneDateKey(now) > lastDay.toISOString().slice(0, 10);
}

export async function getTicket(
  prisma: PrismaClient,
  token: string,
  now = new Date(),
): Promise<PublicTicket | null> {
  const registration = await prisma.registration.findFirst({
    where: { qrToken: token, status: 'PAID' },
    include: { event: true },
  });

  if (!registration || isTicketExpired(registration.event.eventDate, now)) {
    return null;
  }

  return {
    playerName: `${registration.playerFirstName} ${registration.playerLastName}`.trim(),
    qrCode: await qrDataUrl(token),
    event: {
      name: registration.event.name,
      eventDate: registration.event.eventDate.toISOString(),
      venue: registration.event.venue,
      startTime: registration.event.startTime,
      gameStartTime: registration.event.gameStartTime,
    },
    bibNumber: registration.checkedInAt ? registration.bibNumber : null,
  };
}

export async function getTicketCalendar(
  prisma: PrismaClient,
  token: string,
  now = new Date(),
): Promise<{ calendar: string; filename: string } | null> {
  const registration = await prisma.registration.findFirst({
    where: { qrToken: token, status: 'PAID' },
    include: { event: true },
  });
  if (!registration || isPastRetentionCutoff(registration.event.eventDate, now)) return null;
  return {
    calendar: buildTrialCalendar(registration.event, `${registration.id}@chisholmnetball.com`),
    filename: `trials-${registration.id}.ics`,
  };
}

export async function getPublicEvent(
  prisma: PrismaClient,
  id: string,
  policySnapshotBaseUrl = '',
): Promise<PublicEvent | null> {
  const event = await prisma.event.findUnique({
    where: { id },
    include: { policySnapshots: { orderBy: { version: 'desc' }, take: 1, select: { version: true } } },
  });
  if (!event || event.status === 'DRAFT') {
    return null;
  }

  const latestSnapshot = event.policySnapshots[0];
  const snapshotPolicyUrl = latestSnapshot
    ? policySnapshotUrl(policySnapshotBaseUrl, event.id, latestSnapshot.version)
    : event.policyUrl ?? DEFAULT_POLICY_URL;

  return {
    id: event.id,
    name: event.name,
    division: event.division,
    section: event.section,
    eventDate: event.eventDate.toISOString(),
    venue: event.venue,
    gameStartTime: event.gameStartTime,
    startTime: event.startTime,
    competitionYear: event.competitionYear,
    registrationFeeCents: event.registrationFeeCents,
    currency: 'aud',
    policyUrl: snapshotPolicyUrl,
    minAge: event.minAge,
    maxAge: event.maxAge,
    courts: event.courts,
    status: event.status,
    registrationClosesAt: event.registrationClosesAt.toISOString(),
    registrationClosedAt: event.registrationClosedAt?.toISOString() ?? null,
  };
}
