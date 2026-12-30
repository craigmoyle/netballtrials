import type { AdminRegistrationCorrectionDTO, AnnualCloneInput, AuthUser, BibColorDTO, CheckInResult, CheckInSummary, CommunicationRecipientDTO, EmailLogDTO, EmailTemplateDTO, EventCourtColorDTO, EventDTO, EventInput, GamePlayerDTO, IncompleteRegistrationDTO, LookupResult, ManualRoundInputDTO, ManualSuffixInputDTO, MemberAssociationDTO, ParentCheckoutDTO, ParentRegistrationDTO, ParentRegistrationUpdateDTO, PublicAssociationDTO, PlayerHistoryResultDTO, PlanRevisionSummaryDTO, PlannerGapDTO, PublicEventDTO, RegistrationStatus, ReviewItemDTO, RosterDTO, RosterRegistrationDTO, RoundPlanDTO, PlannerPreviewDTO, PublicTrialDTO, RegistrationChangeDTO, ScheduledMessageDTO, TicketDTO, IntegrationStatusDTO, SiteAssociationCampaignDTO, SiteAssociationCommunicationPreviewDTO, RegistrationOverviewEventDTO, AutomaticEmailSettingsDTO, TestEmailOutboxDTO, AdminStaffListDTO, PlanningChangeDTO, SelectorPositionOrder, AuditEventDTO } from '@netball-trials/types';

export type PlannerExportType = 'selector_sheets_print' | 'round_handouts_print' | 'player_reference_print';

export class ApiError extends Error {
  readonly status: number;
  readonly fields?: string[];
  readonly competitionYear?: number;
  readonly minAge?: number;
  readonly maxAge?: number;

  constructor(status: number, message: string, fields?: string[], details: { competitionYear?: number; minAge?: number; maxAge?: number } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.fields = fields;
    this.competitionYear = details.competitionYear;
    this.minAge = details.minAge;
    this.maxAge = details.maxAge;
  }
}

async function fetchResponse(baseUrl: string, path: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  if (init?.body !== undefined && !headers.has('content-type')) headers.set('content-type', 'application/json');
  try {
    return await fetch(`${baseUrl}${path}`, { credentials: 'include', ...init, headers });
  } catch {
    throw new ApiError(0, 'network_error');
  }
}

// Returns null for an empty body and undefined when the body is not JSON
// (e.g. an HTML error page from a proxy).
async function readJson(response: Response): Promise<any> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

async function request<T>(baseUrl: string, path: string, init?: RequestInit): Promise<T> {
  const response = await fetchResponse(baseUrl, path, init);
  const body = await readJson(response);

  if (!response.ok) {
    throw new ApiError(response.status, body?.error ?? 'request_failed', body?.fields, body ?? {});
  }
  if (body === undefined) throw new ApiError(response.status, 'invalid_json');

  return body as T;
}

async function requestHtml(baseUrl: string, path: string): Promise<string> {
  const response = await fetchResponse(baseUrl, path);
  const text = await response.text();
  if (!response.ok) {
    let message = 'request_failed';
    try { message = JSON.parse(text)?.error ?? message; } catch { /* retain the generic error for non-JSON responses */ }
    throw new ApiError(response.status, message);
  }
  return text;
}

type ManualRoundResult =
  | { ok: true; plan: RoundPlanDTO }
  | { ok: false; reason: 'invalid_plan'; errors: PlannerGapDTO[] }
  | { ok: false; reason: 'warnings_required'; warnings: PlannerGapDTO[] };

async function manualPlanAction(baseUrl: string, path: string, input: ManualRoundInputDTO | ManualSuffixInputDTO): Promise<ManualRoundResult> {
  const response = await fetchResponse(baseUrl, path, { method: 'POST', body: JSON.stringify(input) });
  const body = await readJson(response);
  if (response.status === 422 && body?.error === 'invalid_plan') {
    return { ok: false, reason: 'invalid_plan', errors: (body.errors ?? []) as PlannerGapDTO[] };
  }
  if (response.status === 422 && body?.error === 'warnings_require_confirmation') {
    return { ok: false, reason: 'warnings_required', warnings: (body.warnings ?? []) as PlannerGapDTO[] };
  }
  if (!response.ok) throw new ApiError(response.status, body?.error ?? 'request_failed');
  return { ok: true, plan: body as RoundPlanDTO };
}

async function manualRoundAction(baseUrl: string, eventId: string, round: number, input: ManualRoundInputDTO): Promise<ManualRoundResult> {
  return manualPlanAction(baseUrl, `/api/admin/events/${eventId}/plan/rounds/${round}/manual`, input);
}

async function planAction(
  baseUrl: string,
  path: string,
  init?: RequestInit,
): Promise<{ ok: true; plan: RoundPlanDTO } | { ok: false; gaps: PlannerGapDTO[] }> {
  const response = await fetchResponse(baseUrl, path, init);
  const body = await readJson(response);
  if (response.status === 422) {
    // Some refusals, such as completing a round out of order, carry only a message.
    return { ok: false, gaps: (body?.gaps ?? (body?.message ? [{ code: body.error, message: body.message }] : [])) as PlannerGapDTO[] };
  }
  if (!response.ok) {
    throw new ApiError(response.status, body?.error ?? 'request_failed');
  }
  return { ok: true, plan: body as RoundPlanDTO };
}

export function apiClient(baseUrl: string) {
  return {
    requestParentAccessLink: (email: string) =>
      request<{ status: string }>(baseUrl, '/api/public/parent-access/request-link', { method: 'POST', body: JSON.stringify({ email }) }),
    verifyParentAccessToken: (token: string, dateOfBirth?: string) =>
      request<{ status: 'signed_in'; checkout_status: 'not_required' | 'ready' | 'failed' }>(baseUrl, '/api/public/parent-access/verify', { method: 'POST', body: JSON.stringify({ token, dateOfBirth }) }),
    listParentRegistrations: () => request<ParentRegistrationDTO[]>(baseUrl, '/api/parent/registrations'),
    logoutParent: () => request<unknown>(baseUrl, '/api/parent/logout', { method: 'POST' }),
    updateParentRegistration: (id: string, patch: ParentRegistrationUpdateDTO) =>
      request<ParentRegistrationDTO>(baseUrl, `/api/parent/registrations/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
    withdrawParentRegistration: (id: string) =>
      request<ParentRegistrationDTO>(baseUrl, `/api/parent/registrations/${id}/withdraw`, { method: 'POST' }),
    continueParentCheckout: (id: string) =>
      request<ParentCheckoutDTO>(baseUrl, `/api/parent/registrations/${id}/checkout`, { method: 'POST' }),
    requestParentEmailChange: (email: string) =>
      request<{ status: 'sent' }>(baseUrl, '/api/parent/email-change', { method: 'POST', body: JSON.stringify({ email }) }),
    confirmParentEmailChange: (token: string) =>
      request<{ status: 'email_updated'; email: string }>(baseUrl, '/api/parent/email-change/confirm', { method: 'POST', body: JSON.stringify({ token }) }),
    listIncompleteRegistrations: (eventId: string) =>
      request<IncompleteRegistrationDTO[]>(baseUrl, `/api/admin/events/${eventId}/incomplete-registrations`),
    getRegistrationChanges: (eventId: string, registrationId: string) =>
      request<RegistrationChangeDTO[]>(baseUrl, `/api/admin/events/${eventId}/registrations/${registrationId}/changes`),
    requestIncompleteRegistrationEmailCorrection: (eventId: string, registrationId: string, email: string, familyConfirmed: true) =>
      request<{ status: 'sent' }>(baseUrl, `/api/admin/events/${eventId}/incomplete-registrations/${registrationId}/email-correction`, { method: 'POST', body: JSON.stringify({ email, familyConfirmed }) }),
    sendIncompleteRegistrationReminder: (eventId: string, registrationId: string) =>
      request<{ status: 'sent' }>(baseUrl, `/api/admin/events/${eventId}/incomplete-registrations/${registrationId}/reminder`, { method: 'POST' }),
    requestLink: (email: string) =>
      request<{ status: string }>(baseUrl, '/api/auth/request-link', {
        method: 'POST',
        body: JSON.stringify({ email }),
      }),
    verify: (token: string) =>
      request<{ status: string }>(baseUrl, '/api/auth/verify', {
        method: 'POST',
        body: JSON.stringify({ token }),
      }),
    getRuntimeEnvironment: () => request<{ appEnv: 'testing' | 'production'; testAccessRequired: boolean }>(baseUrl, '/api/health'),
    me: () => request<{ user: AuthUser }>(baseUrl, '/api/auth/me'),
    listStaff: () => request<AdminStaffListDTO>(baseUrl, '/api/admin/staff'),
    inviteStaff: (email: string) => request<{ status: string }>(baseUrl, '/api/admin/staff/invites', { method: 'POST', body: JSON.stringify({ email }) }),
    removeStaff: (id: string) => request<unknown>(baseUrl, `/api/admin/staff/${id}`, { method: 'DELETE' }),
    logout: () => request<unknown>(baseUrl, '/api/auth/logout', { method: 'POST' }),
    listEvents: () => request<EventDTO[]>(baseUrl, '/api/admin/events'),
    getRegistrationOverview: () => request<RegistrationOverviewEventDTO[]>(baseUrl, '/api/admin/registration-overview'),
    searchPlayerHistory: (playerName: string, dateOfBirth: string) =>
      request<PlayerHistoryResultDTO>(baseUrl, '/api/admin/player-history', { method: 'POST', body: JSON.stringify({ playerName, dateOfBirth }) }),
    getEvent: (id: string) => request<EventDTO>(baseUrl, `/api/admin/events/${id}`),
    createEvent: (input: EventInput) =>
      request<EventDTO>(baseUrl, '/api/admin/events', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    updateEvent: (id: string, patch: Omit<Partial<EventInput>, 'policyUrl'> & { policyUrl?: string | null }) =>
      request<EventDTO>(baseUrl, `/api/admin/events/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    uploadPolicyDocument: (id: string, input: { fileName: string; pdfBase64: string }) =>
      request<{ policyDocumentName: string; policyUrl: string }>(baseUrl, `/api/admin/events/${id}/policy-document`, { method: 'PUT', body: JSON.stringify(input) }),
    deletePolicyDocument: (id: string) => request<unknown>(baseUrl, `/api/admin/events/${id}/policy-document`, { method: 'DELETE' }),
    openEvent: (id: string, reopen?: { registrationClosesAt: string; confirmReopen: true }) => request<EventDTO>(baseUrl, `/api/admin/events/${id}/open`, { method: 'POST', ...(reopen ? { body: JSON.stringify(reopen) } : {}) }),
    closeEvent: (id: string) => request<EventDTO>(baseUrl, `/api/admin/events/${id}/close`, { method: 'POST' }),
    cloneEvent: (id: string, input: AnnualCloneInput) => request<EventDTO>(baseUrl, `/api/admin/events/${id}/clone`, {
      method: 'POST', body: JSON.stringify(input),
    }),
    deleteEvent: (id: string) => request<unknown>(baseUrl, `/api/admin/events/${id}`, { method: 'DELETE' }),
    checkInSettings: (id: string) => request<{ pinConfigured: boolean; checkInClosedAt: string | null }>(baseUrl, `/api/admin/events/${id}/check-in-settings`),
    setCheckInPin: (id: string, pin: string) => request<unknown>(baseUrl, `/api/admin/events/${id}/check-in-pin`, { method: 'PUT', body: JSON.stringify({ pin }) }),
    clearCheckInPin: (id: string) => request<unknown>(baseUrl, `/api/admin/events/${id}/check-in-pin`, { method: 'DELETE' }),
    closeCheckIn: (id: string) => request<unknown>(baseUrl, `/api/admin/events/${id}/check-in/close`, { method: 'POST' }),
    reopenCheckIn: (id: string) => request<unknown>(baseUrl, `/api/admin/events/${id}/check-in/reopen`, { method: 'POST', body: JSON.stringify({ confirmReopen: true }) }),
    getRoster: (id: string) => request<RosterDTO>(baseUrl, `/api/admin/events/${id}/roster`),
    correctRegistration: (eventId: string, registrationId: string, patch: AdminRegistrationCorrectionDTO) =>
      request<RosterRegistrationDTO>(baseUrl, `/api/admin/events/${eventId}/registrations/${registrationId}`, {
        method: 'PATCH', body: JSON.stringify(patch),
      }),
    recordRosterPrint: (id: string) => request<unknown>(baseUrl, `/api/admin/events/${id}/roster/print`, { method: 'POST' }),
    listAssociations: () => request<MemberAssociationDTO[]>(baseUrl, '/api/admin/associations'),
    listBibColors: () => request<BibColorDTO[]>(baseUrl, '/api/admin/bib-colors'),
    createBibColor: (input: { name: string; hex: string }) =>
      request<BibColorDTO>(baseUrl, '/api/admin/bib-colors', { method: 'POST', body: JSON.stringify(input) }),
    updateBibColor: (id: string, patch: { name?: string; hex?: string }) =>
      request<BibColorDTO>(baseUrl, `/api/admin/bib-colors/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
    archiveBibColor: (id: string) => request<unknown>(baseUrl, `/api/admin/bib-colors/${id}`, { method: 'DELETE' }),
    getCourtColors: (eventId: string) => request<EventCourtColorDTO[]>(baseUrl, `/api/admin/events/${eventId}/court-colors`),
    setCourtColors: (eventId: string, court: number, pair: { teamAColorId: string; teamBColorId: string }) =>
      request<EventCourtColorDTO>(baseUrl, `/api/admin/events/${eventId}/court-colors/${court}`, { method: 'PUT', body: JSON.stringify(pair) }),

    createAssociation: (input: { name: string; primaryContactName?: string | null; primaryContactEmail?: string | null }) => request<MemberAssociationDTO>(baseUrl, '/api/admin/associations', { method: 'POST', body: JSON.stringify(input) }),
    updateAssociation: (id: string, patch: { active?: boolean; primaryContactName?: string | null; primaryContactEmail?: string | null }) => request<MemberAssociationDTO>(baseUrl, `/api/admin/associations/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
    setAssociationActive: (id: string, active: boolean) => request<MemberAssociationDTO>(baseUrl, `/api/admin/associations/${id}`, { method: 'PATCH', body: JSON.stringify({ active }) }),
    listPublicAssociations: () => request<PublicAssociationDTO[]>(baseUrl, '/api/public/associations'),
    listPublicEvents: () => request<PublicTrialDTO[]>(baseUrl, '/api/public/events'),
    getPublicEvent: (id: string) =>
      request<PublicEventDTO>(baseUrl, `/api/public/events/${id}`),
    register: (id: string, input: Record<string, unknown>) =>
      request<{ status: 'received' }>(
        baseUrl,
        `/api/public/events/${id}/registrations`,
        { method: 'POST', body: JSON.stringify(input) },
      ),
    completeFakePayment: (simulationToken: string) =>
      request<{ status: 'paid' | 'not_completed' }>(baseUrl, '/api/public/fake-checkouts/complete', {
        method: 'POST',
        body: JSON.stringify({ simulationToken }),
      }),
    completeLateArrival: (eventId: string, registrationId: string) =>
      request<CheckInResult & { planning: PlanningChangeDTO }>(baseUrl, `/api/admin/events/${eventId}/registrations/${registrationId}/late-arrival`, { method: 'POST' }),
    removeRegistration: (eventId: string, registrationId: string, input: { reason: string; note: string }) =>
      request<{ id: string; status: RegistrationStatus; planning: PlanningChangeDTO }>(baseUrl, `/api/admin/events/${eventId}/registrations/${registrationId}/remove`, {
        method: 'POST', body: JSON.stringify(input),
      }),
    markRegistrationDuplicate: (eventId: string, registrationId: string, input: { duplicateOfRegistrationId: string; reason: 'Duplicate'; note: string }) =>
      request<{ id: string; status: RegistrationStatus; planning: PlanningChangeDTO }>(baseUrl, `/api/admin/events/${eventId}/registrations/${registrationId}/duplicate`, {
        method: 'POST', body: JSON.stringify(input),
      }),
    dayOfRegistration: (id: string, input: Record<string, unknown>) =>
      request<{ status: 'received'; nextStep: 'verify-email' | 'checkout' }>(baseUrl, `/api/admin/events/${id}/day-of-registration`, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    getRegistrationStatus: (sessionId: string) =>
      request<{
        status: RegistrationStatus;
        ticketPath?: string;
        calendarUrl?: string;
        ticket?: TicketDTO | null;
      }>(baseUrl, `/api/public/checkout-sessions/${sessionId}/status`),
    getTicket: (token: string) =>
      request<TicketDTO>(baseUrl, `/api/public/ticket/${encodeURIComponent(token)}`),
    ticketCalendarUrl: (token: string) => `${baseUrl}/api/public/ticket/${encodeURIComponent(token)}/calendar`,
    openAdminCheckIn: (eventId: string) =>
      request<{ eventName: string }>(baseUrl, `/api/admin/events/${eventId}/check-in/session`, { method: 'POST' }),
    openCheckIn: (eventId: string, pin: string) =>
      request<{ eventName: string }>(baseUrl, '/api/check-in/session', {
        method: 'POST',
        body: JSON.stringify({ eventId, pin }),
      }),
    checkInSummary: () => request<CheckInSummary>(baseUrl, '/api/check-in/session'),
    lookup: (query: string) =>
      request<LookupResult[]>(baseUrl, '/api/check-in/lookup', { method: 'POST', body: JSON.stringify({ q: query }) }),
    closeCheckInSession: () => request<unknown>(baseUrl, '/api/check-in/session', { method: 'DELETE' }),
    scan: (token: string) =>
      request<CheckInResult>(baseUrl, '/api/check-in/scan', {
        method: 'POST',
        body: JSON.stringify({ token }),
      }),
    manualCheckIn: (id: string) =>
      request<CheckInResult>(baseUrl, `/api/check-in/registrations/${id}`, { method: 'POST' }),
    undoCheckIn: (id: string) =>
      request<unknown>(baseUrl, `/api/check-in/registrations/${id}/undo`, { method: 'POST' }),
    getPlan: async (eventId: string) => {
      try {
        return await request<RoundPlanDTO>(baseUrl, `/api/admin/events/${eventId}/plan`);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
    getPublishedPlan: async (eventId: string) => {
      try {
        return await request<RoundPlanDTO>(baseUrl, `/api/admin/events/${eventId}/plan?published=true`);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
    getPlanPreview: (eventId: string) => request<PlannerPreviewDTO>(baseUrl, `/api/admin/events/${eventId}/plan/preview`),
    getPlanRevisions: (eventId: string) => request<PlanRevisionSummaryDTO[]>(baseUrl, `/api/admin/events/${eventId}/plan/revisions`),
    getPlanRevision: (eventId: string, planId: string) => request<RoundPlanDTO>(baseUrl, `/api/admin/events/${eventId}/plan/revisions/${planId}`),
    getGameRoster: (eventId: string) => request<GamePlayerDTO[]>(baseUrl, `/api/admin/events/${eventId}/game-roster`),
    saveManualRound: (eventId: string, round: number, input: ManualRoundInputDTO) => manualRoundAction(baseUrl, eventId, round, input),
    completePlanRound: (eventId: string, round: number, sourcePlanId: string) =>
      planAction(baseUrl, `/api/admin/events/${eventId}/plan/rounds/${round}/complete`, {
        method: 'POST', body: JSON.stringify({ sourcePlanId }),
      }),
    generatePlan: (eventId: string, selectorPositionOrder: SelectorPositionOrder = 'MIRRORED') =>
      planAction(baseUrl, `/api/admin/events/${eventId}/plan/generate`, { method: 'POST', body: JSON.stringify({ selectorPositionOrder }) }),
    publishPlan: (eventId: string, planId: string) =>
      planAction(baseUrl, `/api/admin/events/${eventId}/plan/publish`, { method: 'POST', body: JSON.stringify({ planId }) }),
    reconcilePlan: (eventId: string) =>
      planAction(baseUrl, `/api/admin/events/${eventId}/plan/reconcile`, { method: 'POST' }),
    regeneratePlan: (eventId: string, fromRound: number, sourcePlanId: string, removedRegistrationIds?: string[], selectorPositionOrder?: SelectorPositionOrder) =>
      planAction(baseUrl, `/api/admin/events/${eventId}/plan/regenerate`, {
        method: 'POST',
        body: JSON.stringify({ fromRound, sourcePlanId, ...(removedRegistrationIds ? { removedRegistrationIds } : {}), ...(selectorPositionOrder ? { selectorPositionOrder } : {}) }),
      }),
    returnPlayerToPlan: (eventId: string, registrationId: string, sourcePlanId: string) =>
      planAction(baseUrl, `/api/admin/events/${eventId}/plan/players/${registrationId}/return`, { method: 'POST', body: JSON.stringify({ sourcePlanId }) }),
    saveManualSuffix: (eventId: string, input: ManualSuffixInputDTO) =>
      manualPlanAction(baseUrl, `/api/admin/events/${eventId}/plan/suffix/manual`, input),
    recordExport: (eventId: string, exportType: PlannerExportType) => request<unknown>(baseUrl, `/api/admin/events/${eventId}/exports/audit`, { method: 'POST', body: JSON.stringify({ exportType }) }),
    getSheetsHtml: (eventId: string) => requestHtml(baseUrl, `/api/admin/events/${eventId}/sheets`),
    getBlankSheetHtml: (eventId: string) => requestHtml(baseUrl, `/api/admin/events/${eventId}/sheets/blank`),
    listAuditLog: (eventId = '') => request<{ events: Array<{ id: string; name: string }>; records: AuditEventDTO[] }>(baseUrl, `/api/admin/audit-log${eventId ? `?eventId=${encodeURIComponent(eventId)}` : ''}`),
    listNeedsAttention: (eventId: string, includeResolved = false) =>
      request<ReviewItemDTO[]>(baseUrl, `/api/admin/events/${eventId}/needs-attention${includeResolved ? '?includeResolved=true' : ''}`),
    resolveNeedsAttention: (eventId: string, itemId: string, reason: string) =>
      request<ReviewItemDTO>(baseUrl, `/api/admin/events/${eventId}/needs-attention/${itemId}/resolve`, {
        method: 'POST', body: JSON.stringify({ reason }),
      }),
    listReview: (eventId: string, includeResolved = false) =>
      request<ReviewItemDTO[]>(baseUrl, `/api/admin/events/${eventId}/needs-attention${includeResolved ? '?includeResolved=true' : ''}`),
    resolveReview: (eventId: string, itemId: string, reason: string) =>
      request<ReviewItemDTO>(baseUrl, `/api/admin/events/${eventId}/needs-attention/${itemId}/resolve`, {
        method: 'POST', body: JSON.stringify({ reason }),
      }),
    withdrawRegistration: (eventId: string, registrationId: string, input: { reason: string; note: string }) =>
      request<{ id: string; status: RegistrationStatus; planning: PlanningChangeDTO }>(
        baseUrl,
        `/api/admin/events/${eventId}/registrations/${registrationId}/withdraw`,
        { method: 'POST', body: JSON.stringify(input) },
      ),
    getCommunicationRecipients: (eventId: string) =>
      request<{ participants: CommunicationRecipientDTO[] }>(baseUrl, `/api/admin/events/${eventId}/communications/recipients`),
    previewCommunication: (eventId: string, input: { audience: 'participants'; recipientIds: string[] }) =>
      request<{ count: number; recipients: CommunicationRecipientDTO[] }>(baseUrl, `/api/admin/events/${eventId}/communications/preview`, { method: 'POST', body: JSON.stringify(input) }),
    sendCommunication: (eventId: string, input: { audience: 'participants'; recipientIds: string[]; previewedRecipients?: Array<{ id: string; email: string }>; subject: string; text: string; batchId: string }) =>
      request<{ batchId: string; sent: number; simulated: number; failed: number; ambiguous: number; pending: number; deliveryIds: string[] }>(baseUrl, `/api/admin/events/${eventId}/communications/send`, { method: 'POST', body: JSON.stringify(input) }),
    getIntegrationSettings: () => request<IntegrationStatusDTO>(baseUrl, '/api/admin/settings/integrations'),
    getAutomaticEmailSettings: () => request<AutomaticEmailSettingsDTO>(baseUrl, '/api/admin/settings/automatic-email'),
    updateAutomaticEmailSettings: (input: Omit<AutomaticEmailSettingsDTO, 'updatedAt'>) => request<AutomaticEmailSettingsDTO>(baseUrl, '/api/admin/settings/automatic-email', { method: 'PUT', body: JSON.stringify(input) }),
    listTestEmailOutbox: () => request<TestEmailOutboxDTO[]>(baseUrl, '/api/admin/test-email-outbox'),
    clearTestEmailOutbox: () => request<void>(baseUrl, '/api/admin/test-email-outbox', { method: 'DELETE' }),
    updateInfisicalConnection: (input: { apiUrl: string; projectId: string; environment: string; secretPath: string }) => request<IntegrationStatusDTO>(baseUrl, '/api/admin/settings/integrations/infisical', { method: 'PUT', body: JSON.stringify(input) }),
    listSiteAssociationCampaigns: () => request<SiteAssociationCampaignDTO[]>(baseUrl, '/api/admin/communications/site/campaigns'),
    previewSiteAssociationCommunication: (input: { eventIds: string[]; associationIds: string[]; subject: string; text: string }) =>
      request<SiteAssociationCommunicationPreviewDTO & { count: number }>(baseUrl, '/api/admin/communications/site/preview', { method: 'POST', body: JSON.stringify(input) }),
    sendSiteAssociationCommunication: (input: { eventIds: string[]; associationIds: string[]; previewedRecipients?: Array<{ id: string; email: string }>; subject: string; text: string; batchId?: string }) =>
      request<SiteAssociationCampaignDTO>(baseUrl, '/api/admin/communications/site/send', { method: 'POST', body: JSON.stringify(input) }),
    scheduleSiteAssociationCommunication: (input: { eventIds: string[]; associationIds: string[]; previewedRecipients?: Array<{ id: string; email: string }>; subject: string; text: string; scheduledLocal: string; batchId?: string }) =>
      request<SiteAssociationCampaignDTO>(baseUrl, '/api/admin/communications/site/schedule', { method: 'POST', body: JSON.stringify(input) }),
    updateSiteAssociationCommunication: (id: string, input: { eventIds: string[]; associationIds: string[]; previewedRecipients?: Array<{ id: string; email: string }>; subject: string; text: string; scheduledLocal: string; expectedUpdatedAt: string }) =>
      request<SiteAssociationCampaignDTO>(baseUrl, `/api/admin/communications/site/campaigns/${id}`, { method: 'PUT', body: JSON.stringify(input) }),
    cancelSiteAssociationCommunication: (id: string) => request<{ status: string }>(baseUrl, `/api/admin/communications/site/campaigns/${id}/cancel`, { method: 'POST' }),
    retrySiteAssociationCommunication: (id: string, deliveryIds: string[], includeAmbiguous = false) =>
      request<{ batchId: string; sent: number; simulated: number; failed: number; ambiguous: number; pending: number }>(baseUrl, `/api/admin/communications/site/campaigns/${id}/retry`, { method: 'POST', body: JSON.stringify({ deliveryIds, includeAmbiguous }) }),
    listCommunicationTemplates: () => request<EmailTemplateDTO[]>(baseUrl, '/api/admin/communications/templates'),
    saveCommunicationTemplate: (input: { name: string; audience: 'participants' | 'associations'; subject: string; body: string }) =>
      request<EmailTemplateDTO>(baseUrl, '/api/admin/communications/templates', { method: 'POST', body: JSON.stringify(input) }),
    updateCommunicationTemplate: (id: string, input: { name: string; audience: 'participants' | 'associations'; subject: string; body: string }) =>
      request<EmailTemplateDTO>(baseUrl, `/api/admin/communications/templates/${id}`, { method: 'PUT', body: JSON.stringify(input) }),
    deleteCommunicationTemplate: (templateId: string) => request<unknown>(baseUrl, `/api/admin/communications/templates/${templateId}`, { method: 'DELETE' }),
    listScheduledCommunications: (eventId: string) => request<ScheduledMessageDTO[]>(baseUrl, `/api/admin/events/${eventId}/communications/scheduled`),
    scheduleCommunication: (eventId: string, input: { audience: 'participants'; recipientIds: string[]; previewedRecipients?: Array<{ id: string; email: string }>; subject: string; text: string; scheduledLocal: string; batchId: string }) =>
      request<ScheduledMessageDTO>(baseUrl, `/api/admin/events/${eventId}/communications/schedule`, { method: 'POST', body: JSON.stringify(input) }),
    updateScheduledCommunication: (eventId: string, id: string, input: { audience: 'participants'; recipientIds: string[]; previewedRecipients?: Array<{ id: string; email: string }>; subject: string; text: string; scheduledLocal: string; expectedUpdatedAt: string }) =>
      request<ScheduledMessageDTO>(baseUrl, `/api/admin/events/${eventId}/communications/scheduled/${id}`, { method: 'PUT', body: JSON.stringify(input) }),
    cancelScheduledCommunication: (eventId: string, id: string) => request<{ status: string }>(baseUrl, `/api/admin/events/${eventId}/communications/scheduled/${id}/cancel`, { method: 'POST' }),
    listCommunicationDeliveries: (eventId: string) => request<EmailLogDTO[]>(baseUrl, `/api/admin/events/${eventId}/communications/deliveries`),
    retryCommunication: (eventId: string, batchId: string, deliveryIds: string[], includeAmbiguous = false) =>
      request<{ batchId: string; sent: number; simulated: number; failed: number; ambiguous: number; pending: number }>(baseUrl, `/api/admin/events/${eventId}/communications/${batchId}/retry`, { method: 'POST', body: JSON.stringify({ deliveryIds, includeAmbiguous }) }),
  };
}

export type ApiClient = ReturnType<typeof apiClient>;
