export const POSITIONS = ['GS', 'GA', 'WA', 'C', 'WD', 'GD', 'GK'] as const;
export type Position = (typeof POSITIONS)[number];

export function melbourneDateKey(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export interface AgeRange {
  minAge: number;
  maxAge: number;
}

/** Trialling for All Abilities can reveal a disability, so registering for it needs its own consent. */
export function isAllAbilities(division: string): boolean {
  return division.trim().toLowerCase() === 'all abilities';
}

export function defaultAgeRange(division: string): AgeRange {
  switch (division.trim().toLowerCase()) {
    case '15/u': return { minAge: 12, maxAge: 15 };
    case '17/u': return { minAge: 14, maxAge: 17 };
    case 'open': return { minAge: 15, maxAge: 99 };
    case 'all abilities': return { minAge: 10, maxAge: 99 };
    default: return { minAge: 5, maxAge: 99 };
  }
}

export type StaffRole = 'ADMIN';

export type EventStatus = 'DRAFT' | 'OPEN' | 'CLOSED';

export interface AuthUser {
  id: string;
  email: string;
  role: StaffRole;
}

export interface AdminStaffDTO {
  id: string;
  email: string;
  createdAt: string;
  canRemove: boolean;
}

export interface AdminStaffListDTO {
  admins: AdminStaffDTO[];
  maxAdmins: number | null;
}

export interface EventDTO {
  id: string;
  name: string;
  competitionYear: number;
  division: string;
  section: string;
  eventDate: string;
  venue: string;
  startTime: string;
  endTime: string;
  gameStartTime: string;
  registrationClosesAt: string;
  registrationClosedAt: string | null;
  registrationFeeCents: number;
  courts: number;
  rank1Min: number;
  rank2Min: number;
  rank3Min: number;
  playMinutes: number;
  changeoverMinutes: number;
  minAge: number;
  maxAge: number;
  policyUrl: string | null;
  policyDocumentName: string | null;
  status: EventStatus;
  publishedPlanId?: string | null;
}

export interface RegistrationOverviewEventDTO {
  id: string;
  name: string;
  competitionYear: number;
  division: string;
  section: string;
  eventDate: string;
  startTime: string;
  paidRegistrations: number;
  paidWithdrawals: number;
  pendingRegistrations: number;
  daysUntilStart: number;
  priorYears: Array<{ competitionYear: number; paidRegistrationsAtSameLeadTime: number }>;
}

export interface PublicAssociationDTO {
  id: string;
  name: string;
  active: boolean;
}

export interface MemberAssociationDTO extends PublicAssociationDTO {
  primaryContactName: string | null;
  primaryContactEmail: string | null;
}

export interface BibColorDTO {
  id: string;
  name: string;
  hex: string;
  archivedAt: string | null;
}

export interface EventCourtColorDTO {
  court: number;
  teamAColor: BibColorDTO | null;
  teamBColor: BibColorDTO | null;
}

export type EventInput = Omit<EventDTO, 'id' | 'status' | 'publishedPlanId' | 'policyDocumentName' | 'registrationClosedAt'>;

export interface AnnualCloneInput {
  competitionYear: number;
  eventDate: string;
  registrationClosesAt: string;
}

export interface PublicEventDTO {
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
  status: EventStatus;
  registrationClosesAt: string;
  registrationClosedAt: string | null;
}

export interface PublicTrialDTO {
  id: string;
  name: string;
  division: string;
  section: string;
  eventDate: string;
  venue: string;
  startTime: string;
  gameStartTime: string;
  registrationFeeCents: number;
  currency: string;
  status: 'OPEN' | 'CLOSED';
  registrationClosesAt: string;
  registrationClosedAt: string | null;
}

export type RegistrationStatus =
  | 'PENDING'
  | 'PAID'
  | 'EXPIRED'
  | 'FAILED'
  | 'WITHDRAWN'
  | 'DUPLICATE';

export interface EventPolicySnapshotDTO {
  id: string;
  eventId: string;
  version: number;
  policyReference: string;
  competitionYear: number;
  minAge: number;
  maxAge: number;
  policyUrl: string | null;
  policyDocumentName: string | null;
  policyDocumentHash: string | null;
  capturedAt: string;
}

export interface AuditEventDTO {
  id: string;
  eventId: string | null;
  registrationId: string | null;
  actorType: string;
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  reason: string | null;
  beforeState: unknown | null;
  afterState: unknown | null;
  metadata: unknown | null;
  createdAt: string;
  actorEmail?: string | null;
  eventName?: string;
}

export interface TicketDTO {
  playerName: string;
  qrCode: string;
  event: { name: string; eventDate: string; venue: string; startTime: string; gameStartTime: string };
  bibNumber?: number | null;
}

export interface CheckInResult {
  result: 'checked_in' | 'already' | 'refused';
  reason?: 'not_paid' | 'ineligible' | 'unknown';
  registrationId?: string;
  playerName?: string;
  bibNumber?: number;
  referToCommittee: boolean;
}

export interface LookupResult {
  id: string;
  playerName: string;
  bibNumber: number | null;
  checkedIn: boolean;
}

export interface CheckInSummary {
  eventId: string;
  eventName: string;
  registered: number;
  checkedIn: number;
  closed: boolean;
  adminSession?: boolean;
}

export interface RoundSlotDTO {
  id: string;
  round: number;
  court: number;
  position: Position;
  team: number;
  registrationId: string;
  playerName: string;
  bibNumber: number | null;
}

export interface RoundPlanPlayerDTO {
  registrationId: string;
  playerName: string;
  bibNumber: number | null;
  rank1Position: Position;
  rank2Position: Position | null;
  rank3Position: Position | null;
  optInExtraPositions: boolean;
  active: boolean;
  /** For a player taken out of the plan, the last round they still play. */
  leavesAfterRound?: number | null;
}

/** Whether a player in a plan is available in a round. Someone taken out can still play until their last round. */
export function playsInRound(player: { active: boolean; leavesAfterRound?: number | null }, round: number): boolean {
  return player.active || round <= (player.leavesAfterRound ?? 0);
}

export interface PlanSlotInputDTO {
  round: number;
  court: number;
  position: Position;
  team: 0 | 1;
  registrationId: string;
}

export interface ManualRoundInputDTO {
  sourcePlanId: string;
  slots: PlanSlotInputDTO[];
  overrideWarnings: boolean;
}

export interface ManualSuffixInputDTO {
  sourcePlanId: string;
  fromRound: number;
  slots: PlanSlotInputDTO[];
  removedRegistrationIds: string[];
  overrideWarnings: boolean;
}

export type SelectorPositionOrder = 'MIRRORED' | 'REVERSED' | 'SAME';

export interface RoundPlanDTO {
  id: string;
  eventId: string;
  status: 'DRAFT' | 'PUBLISHED';
  revision: number;
  sourcePlanId: string | null;
  frozenThroughRound: number;
  seed: number;
  rounds: number;
  courts: number;
  playMinutes: number;
  changeoverMinutes: number;
  windowMinutes: number;
  rank1Min: number;
  rank2Min: number;
  rank3Min: number;
  selectorPositionOrder?: SelectorPositionOrder;
  eventName: string;
  eventDate: string;
  venue: string;
  gameStartTime: string;
  createdAt: string;
  publishedAt: string | null;
  slots: RoundSlotDTO[];
  players: RoundPlanPlayerDTO[];
  validationWarnings: PlannerGapDTO[];
}

export interface PlannerPreviewDTO {
  checkedInPlayers: number;
  minimumRounds: number;
  requiredMinutes: number;
  windowMinutes: number;
  fitsTimeWindow: boolean;
  /** Who is playing no longer matches the live plan. */
  rosterChanged: boolean;
}

export interface PlannerGapDTO {
  code: string;
  message: string;
  detail?: Record<string, unknown>;
}

export interface PlanRevisionSummaryDTO {
  id: string;
  revision: number;
  status: 'DRAFT' | 'PUBLISHED';
  sourcePlanId: string | null;
  frozenThroughRound: number;
  createdAt: string;
  publishedAt: string | null;
  validationWarnings: PlannerGapDTO[];
}

export interface GamePlayerDTO {
  registrationId: string;
  playerName: string;
  bibNumber: number;
  rank1Position: Position;
  rank2Position: Position | null;
  rank3Position: Position | null;
  optInExtraPositions: boolean;
}

export interface ReviewItemDTO {
  id: string;
  reason: string;
  note: string | null;
  emailLogId: string | null;
  dedupeKey: string | null;
  delivery: { id: string; status: string; attempts: number; to: string } | null;
  createdAt: string;
  resolvedAt: string | null;
  resolvedByUserId: string | null;
  resolutionHistory?: unknown | null;
  registration: {
    id: string;
    playerName: string;
    bibNumber: number | null;
    ageFlagged: boolean;
  } | null;
  link: { path: string; label: string };
}

export interface PlanningChangeDTO {
  draftPlanId: string | null;
  gaps: PlannerGapDTO[];
}

export interface RosterRegistrationDTO {
  id: string;
  playerName: string;
  dateOfBirth: string;
  parentName: string;
  parentEmail: string;
  parentMobile: string;
  memberAssociation: string;
  rank1Position: Position;
  rank2Position: Position | null;
  rank3Position: Position | null;
  optInExtraPositions: boolean;
  ageFlagged: boolean;
  status: RegistrationStatus;
  amountCents: number;
  currency: string;
  bibNumber: number | null;
  checkedInAt: string | null;
  adminAssistedAt: string | null;
  duplicateOfRegistrationId: string | null;
  removedAt: string | null;
  removalReason: string | null;
  removalNote: string | null;
}

export interface AdminRegistrationCorrectionDTO {
  dateOfBirth?: string;
  memberAssociation?: string;
  reason: string;
}

export interface RosterDTO {
  eventId: string;
  registrations: RosterRegistrationDTO[];
  positionCounts: {
    rank1: Partial<Record<Position, number>>;
    rank2: Partial<Record<Position, number>>;
    rank3: Partial<Record<Position, number>>;
    extraOptIn: number;
  };
}

export interface ParentRegistrationUpdateDTO {
  dateOfBirth?: string;
  memberAssociation?: string;
  playerFirstName?: string;
  playerLastName?: string;
  parentName?: string;
  parentMobile?: string;
  rank1Position?: Position;
  rank2Position?: Position | null;
  rank3Position?: Position | null;
  optInExtraPositions?: boolean;
}

export type ParentCheckoutDTO = { checkoutUrl: string } | { simulationToken: string };

export interface ParentRegistrationDTO {
  id: string;
  playerFirstName: string;
  playerLastName: string;
  playerName: string;
  dateOfBirth: string;
  parentName: string;
  parentEmail: string;
  parentMobile: string;
  memberAssociation: string;
  rank1Position: Position;
  rank2Position: Position | null;
  rank3Position: Position | null;
  optInExtraPositions: boolean;
  status: RegistrationStatus;
  amountCents: number;
  currency: string;
  number: number | null;
  checkedInAt: string | null;
  ageFlagged: boolean;
  createdAt: string;
  expiresAt: string;
  parentEmailVerifiedAt: string | null;
  parentFollowUpSentAt: string | null;
  canEdit: boolean;
  canWithdraw: boolean;
  canContinueCheckout: boolean;
  ticketPath: string | null;
  event: {
    id: string;
    name: string;
    eventDate: string;
    venue: string;
    startTime: string;
    gameStartTime: string;
    status: EventStatus;
  };
}

export interface IncompleteRegistrationDTO {
  id: string;
  playerName: string;
  parentEmail: string;
  status: RegistrationStatus;
  parentEmailVerified: boolean;
  startedAt: string;
  checkoutExpiresAt: string;
  followUpSentAt: string | null;
  stage: 'EMAIL_CONFIRMATION' | 'PAYMENT' | 'PAYMENT_EXPIRED';
}

export interface RegistrationChangeDTO {
  id: string;
  actorType: string;
  createdAt: string;
  changedFields: string[];
  changes: Array<{ field: string; before: string | null; after: string | null }>;
}

export interface PlayerHistoryResultDTO {
  entries: PlayerHistoryEntryDTO[];
  truncated: boolean;
}

export interface PlayerHistoryAppearanceDTO {
  round: number;
  court: number;
  team: 0 | 1;
  position: Position;
}

export interface PlayerHistoryEntryDTO {
  registrationId: string;
  playerName: string;
  eventId: string;
  eventName: string;
  eventDate: string;
  competitionYear: number;
  division: string;
  section: string;
  association: string;
  rank1Position: Position;
  rank2Position: Position | null;
  rank3Position: Position | null;
  registrationStatus: RegistrationStatus;
  checkedIn: boolean;
  number: number | null;
  ageFlagged: boolean;
  games: number;
  courtsSeen: number[];
  positionsPlayed: Partial<Record<Position, number>>;
  appearances: PlayerHistoryAppearanceDTO[];
  uniqueOpponents: number;
  repeatOpponentMeetings: number;
}

export interface CommunicationRecipientDTO {
  id: string;
  name: string;
  email: string;
  number: number | null;
  association: string | null;
  registrationStatus: RegistrationStatus | null;
  checkedIn: boolean | null;
  positions: Position[];
  eligible: boolean;
  emailVerified: boolean | null;
}

export interface EmailTemplateDTO {
  id: string;
  name: string;
  audience: 'participants' | 'associations';
  subject: string;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface SiteCommunicationEventDTO {
  id: string;
  name: string;
  division: string;
  section: string;
  eventDate: string;
  venue: string;
  startTime: string;
  gameStartTime: string;
}

export interface SiteAssociationCommunicationPreviewDTO {
  events: SiteCommunicationEventDTO[];
  recipients: CommunicationRecipientDTO[];
  subject: string;
  text: string;
}

export interface SiteAssociationCampaignDTO {
  id: string;
  eventIds: string[];
  eventNames: string[];
  associationIds: string[];
  batchId: string;
  subject: string;
  body: string;
  scheduledAt: string | null;
  status: 'SCHEDULED' | 'SENDING' | 'COMPLETED' | 'CANCELLED' | 'FAILED';
  attempts: number;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  deliveries: Array<Pick<EmailLogDTO, 'id' | 'to' | 'status' | 'simulated' | 'attempts' | 'sentAt' | 'failedAt' | 'error'> & { associationName: string | null }>;
}

export interface TestEmailOutboxDTO {
  id: string;
  to: string;
  subject: string;
  body: string;
  htmlPresent: boolean;
  attachmentMetadata: Array<{ filename: string; contentType: string; sizeBytes: number }> | null;
  inlineImageMetadata: Array<{ filename: string; contentType: string; cid: string; sizeBytes: number }> | null;
  createdAt: string;
  expiresAt: string;
}

export interface AutomaticEmailSettingsDTO {
  confirmationSubject: string;
  confirmationBody: string;
  reminderSubject: string;
  reminderBody: string;
  reminderLeadHours: number;
  finalReminderLeadHours: number;
  updatedAt: string | null;
}

export interface IntegrationStatusDTO {
  mode: 'fake' | 'environment' | 'infisical';
  infisical: {
    configured: boolean;
    connected: boolean;
    apiUrl: string | null;
    projectId: string | null;
    environment: string | null;
    secretPath: string | null;
    updatedAt: string | null;
  };
  stripe: { configured: boolean; updatedAt: string | null };
  gmail: { configured: boolean; updatedAt: string | null };
}

export interface ScheduledMessageDTO {
  id: string;
  eventId: string;
  audience: 'participants' | 'associations';
  recipientIds: string[];
  batchId: string;
  subject: string;
  body: string;
  scheduledAt: string;
  status: 'SCHEDULED' | 'SENDING' | 'COMPLETED' | 'CANCELLED' | 'FAILED';
  attempts: number;
  error: string | null;
  updatedAt: string;
}

export interface EmailLogDTO {
  id: string;
  registrationId: string | null;
  associationId?: string | null;
  senderUserId: string | null;
  batchId: string;
  to: string;
  subject: string;
  body: string;
  kind: string;
  status: 'PENDING' | 'SENDING' | 'SENT' | 'FAILED' | 'AMBIGUOUS' | 'ANONYMIZED';
  simulated: boolean;
  attempts: number;
  createdAt: string;
  lastAttemptAt: string | null;
  sentAt: string | null;
  failedAt: string | null;
  error: string | null;
}

/** Direct opponents: the only pairs that count as meeting on court. */
export const OPPOSING_POSITION = { GS: 'GK', GA: 'GD', WA: 'WD', C: 'C', WD: 'WA', GD: 'GA', GK: 'GS' } as const;

type MatchupSlot = { round: number; court: number; position: Position; team: number; registrationId: string };

/** Unique counts games against opponents faced once; repeat counts every game against opponents faced more than once. */
export function measureOpponentVariety(slots: MatchupSlot[]) {
  const bySeat = new Map<string, MatchupSlot>();
  for (const slot of slots) bySeat.set(`${slot.round}:${slot.court}:${slot.team}:${slot.position}`, slot);

  const pairMeetings = new Map<string, { playerAId: string; playerBId: string; meetings: number }>();
  const meetingsByPlayer = new Map<string, Map<string, number>>();
  for (const slot of slots.filter((candidate) => candidate.team === 0)) {
    const opponent = bySeat.get(`${slot.round}:${slot.court}:1:${OPPOSING_POSITION[slot.position]}`);
    if (!opponent) continue;
    const playerId = slot.registrationId;
    const opponentId = opponent.registrationId;
    const [playerAId, playerBId] = playerId < opponentId ? [playerId, opponentId] : [opponentId, playerId];
    const pairKey = JSON.stringify([playerAId, playerBId]);
    const pair = pairMeetings.get(pairKey);
    pairMeetings.set(pairKey, { playerAId, playerBId, meetings: (pair?.meetings ?? 0) + 1 });
    const playerOpponents = meetingsByPlayer.get(playerId) ?? new Map<string, number>();
    playerOpponents.set(opponentId, (playerOpponents.get(opponentId) ?? 0) + 1);
    meetingsByPlayer.set(playerId, playerOpponents);
    const opponentPlayers = meetingsByPlayer.get(opponentId) ?? new Map<string, number>();
    opponentPlayers.set(playerId, (opponentPlayers.get(playerId) ?? 0) + 1);
    meetingsByPlayer.set(opponentId, opponentPlayers);
  }

  return {
    byPlayer: new Map([...meetingsByPlayer].map(([id, meetings]) => [id, {
      uniqueOpponents: [...meetings.values()].filter((count) => count === 1).length,
      repeatMeetings: [...meetings.values()].filter((count) => count > 1).reduce((total, count) => total + count, 0),
    }])),
    repeatedPairs: [...pairMeetings.values()].filter((pair) => pair.meetings > 1).length,
    repeatedPairings: [...pairMeetings.values()].filter((pair) => pair.meetings > 1),
  };
}
