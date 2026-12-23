import { isValidElement, type ComponentProps, type ReactElement } from 'react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { cleanup, fireEvent, render as renderWithTestingLibrary, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, Link, RouterProvider } from 'react-router-dom';
import { RegisterPage } from './RegisterPage';
import { ApiError } from '../api/client';

const testRouters: ReturnType<typeof createMemoryRouter>[] = [];

afterEach(() => {
  cleanup();
  for (const router of testRouters) router.dispose();
  testRouters.length = 0;
  window.sessionStorage.clear();
  window.localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function render(element: ReactElement) {
  if (!isValidElement(element) || element.type !== RegisterPage) return renderWithTestingLibrary(element);
  const props = element.props as ComponentProps<typeof RegisterPage>;
  const router = createMemoryRouter([
    {
      path: '/register/:eventId',
      element: <><Link to="/leave-registration">Leave registration</Link><RegisterPage {...props} /></>,
    },
    { path: '/leave-registration', element: <h1>Left registration</h1> },
  ], { initialEntries: [`/register/${props.eventId}`] });
  testRouters.push(router);
  return renderWithTestingLibrary(<RouterProvider router={router} />);
}

function publicEvent() {
  return {
    id: 'e1', name: '15/U Ladies', competitionYear: 2027, eventDate: '2026-09-12T00:00:00.000Z',
    venue: 'SNC', startTime: '08:30', gameStartTime: '09:00', registrationFeeCents: 3500, currency: 'aud',
    policyUrl: 'https://chisholmnetball.com/selection-policy/', minAge: 12, maxAge: 15,
    division: '15/U', section: 'Ladies', courts: 5, status: 'OPEN',
    registrationClosesAt: '2099-09-11T22:30:00.000Z', registrationClosedAt: null,
  };
}

const publicDraftKey = 'chisholm-registration-draft:public:v1:e1';

const associations = [
  { id: 'mena', name: 'MENA', active: true },
  { id: 'inactive', name: 'Old Club', active: false },
];

function client(register: ReturnType<typeof vi.fn>, extra: Record<string, unknown> = {}) {
  return {
    getPublicEvent: vi.fn().mockResolvedValue(publicEvent()),
    listPublicAssociations: vi.fn().mockResolvedValue(associations),
    register,
    ...extra,
  } as any;
}

function adminEvent() {
  return { ...publicEvent(), status: 'CLOSED', endTime: '12:00', rank1Min: 2, rank2Min: 1, rank3Min: 1 };
}

async function fillRegistrationForm() {
  fireEvent.change(await screen.findByLabelText(/player first name/i), { target: { value: 'Ada' } });
  fireEvent.change(screen.getByLabelText(/player last name/i), { target: { value: 'Lovelace' } });
  fireEvent.change(screen.getByLabelText(/player date of birth/i), { target: { value: '2012-04-02' } });
  fireEvent.change(await screen.findByLabelText(/first position/i), { target: { value: 'GA' } });
  fireEvent.change(screen.getByLabelText(/parent or guardian name/i), { target: { value: 'Anne' } });
  fireEvent.change(screen.getByLabelText(/parent or guardian email/i), { target: { value: 'anne@example.com' } });
  fireEvent.change(screen.getByLabelText(/parent or guardian mobile/i), { target: { value: '0400000000' } });
  await screen.findByRole('option', { name: 'MENA' });
  fireEvent.change(screen.getByLabelText(/member association/i), { target: { value: 'MENA' } });
  fireEvent.click(document.getElementById('parentAuthorityConfirmed')!);
  fireEvent.click(screen.getByLabelText(/I confirm the player meets the eligibility requirements/));
}

describe('RegisterPage', () => {
  it('shows CLOSED event details and policy without rendering a registration form', async () => {
    const api = client(vi.fn(), { getPublicEvent: vi.fn().mockResolvedValue({ ...publicEvent(), status: 'CLOSED', registrationClosedAt: '2026-09-10T00:00:00.000Z' }) });
    render(<RegisterPage client={api} eventId="e1" />);

    expect(await screen.findByRole('heading', { name: 'Registration closed' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Selection policy (new tab)' })).toBeInTheDocument();
    expect(screen.queryByLabelText(/player first name/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Continue to email verification' })).not.toBeInTheDocument();
  });

  it('shows a parent-friendly strict age rejection and retains entered details', async () => {
    const register = vi.fn().mockRejectedValue(new ApiError(422, 'ineligible', undefined, { competitionYear: 2027, minAge: 12, maxAge: 15 }));
    render(<RegisterPage client={client(register)} eventId="e1" />);
    await fillRegistrationForm();
    fireEvent.click(screen.getByRole('button', { name: 'Continue to email verification' }));

    const alerts = await screen.findAllByRole('alert');
    expect(alerts.some((alert) => /required age at 31 December 2027 is 12–15/i.test(alert.textContent ?? ''))).toBe(true);
    expect(screen.getByLabelText(/player first name/i)).toHaveValue('Ada');
  });

  it('shows neutral next steps after a registration request', async () => {
    const register = vi.fn().mockResolvedValue({ status: 'received' });
    const api = client(register);
    render(<RegisterPage client={api} eventId="e1" />);
    expect(await screen.findByText(/arrival time 08:30 · start time 09:00/i)).toBeInTheDocument();
    await fillRegistrationForm();
    expect(screen.getByRole('button', { name: 'Continue to email verification' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Continue to email verification' }));
    const receiptHeading = await screen.findByRole('heading', { name: 'Confirm your email' });
    expect(screen.getByText(/check the parent or guardian email for a secure confirmation link/i)).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /disability/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Test payment simulation' })).not.toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toBe(receiptHeading));
    const emailHandoffUnload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(emailHandoffUnload);
    expect(emailHandoffUnload.defaultPrevented).toBe(false);
    expect(screen.queryByText(/duplicate/i)).not.toBeInTheDocument();
    expect(api.getPublicEvent).toHaveBeenCalledWith('e1');
    expect(register).toHaveBeenCalledWith('e1', expect.objectContaining({ parentAuthorityConfirmed: true, eligibilityConfirmed: true }));
    expect(window.sessionStorage.getItem(publicDraftKey)).toBeNull();
  });

  it('asks for consent only when registering for All Abilities', async () => {
    const register = vi.fn().mockResolvedValue({ status: 'received' });
    const api = client(register, { getPublicEvent: vi.fn().mockResolvedValue({ ...publicEvent(), division: 'All Abilities' }) });
    render(<RegisterPage client={api} eventId="e1" />);
    await fillRegistrationForm();
    const consent = screen.getByRole('checkbox', { name: /can reveal a disability/i });

    fireEvent.click(screen.getByRole('button', { name: 'Continue to email verification' }));
    expect(await screen.findByText('Agree to the All Abilities consent to register this player.')).toBeInTheDocument();
    expect(register).not.toHaveBeenCalled();

    fireEvent.click(consent);
    fireEvent.click(screen.getByRole('button', { name: 'Continue to email verification' }));
    await screen.findByRole('heading', { name: 'Confirm your email' });
    expect(register).toHaveBeenCalledWith('e1', expect.objectContaining({ allAbilitiesConsent: true }));
  });

  it('offers recovery without resubmitting when verification is throttled', async () => {
    const register = vi.fn().mockRejectedValue({ status: 429, message: 'verification_rate_limited' });
    render(<RegisterPage client={client(register)} eventId="e1" />);
    await fillRegistrationForm();
    fireEvent.click(screen.getByRole('button', { name: 'Continue to email verification' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/manage registrations/i);
    expect(screen.getByLabelText(/player first name/i)).toHaveValue('Ada');
  });

  it('explains that a failed follow-up email can be retried without duplicate registration or charge', async () => {
    const register = vi.fn().mockRejectedValue({ status: 503, message: 'registration_follow_up_unavailable' });
    render(<RegisterPage client={client(register)} eventId="e1" />);
    await fillRegistrationForm();
    fireEvent.click(screen.getByRole('button', { name: 'Continue to email verification' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn’t prepare or send the next-step email/i);
    expect(screen.getByRole('alert')).toHaveTextContent(/won’t create a second registration or charge a payment/i);
    expect(screen.getByLabelText(/player first name/i)).toHaveValue('Ada');
    expect(screen.getByRole('button', { name: 'Continue to email verification' })).toBeEnabled();
  });

  it('marks all server-required controls and leaves optional choices optional', async () => {
    render(<RegisterPage client={client(vi.fn())} eventId="e1" />);
    await screen.findByRole('group', { name: 'Eligibility confirmation' });

    const requiredFields = [
      ['playerFirstName', 'Player first name'],
      ['playerLastName', 'Player last name'],
      ['dateOfBirth', 'Player date of birth'],
      ['parentName', 'Parent or guardian name'],
      ['parentEmail', 'Parent or guardian email'],
      ['parentMobile', 'Parent or guardian mobile'],
      ['memberAssociation', 'Member association'],
      ['rank1Position', 'First position'],
      ['parentAuthorityConfirmed', 'I am authorised to provide these details and consent to their use as described in Privacy details'],
      ['eligibilityConfirmed', 'I confirm the player meets the eligibility requirements'],
    ];
    for (const [id, label] of requiredFields) {
      const control = document.getElementById(id)! as HTMLInputElement | HTMLSelectElement;
      expect(control).toBeRequired();
      expect(control.labels?.[0]?.textContent).toMatch(/\(required\)/i);
      expect(screen.getByLabelText(new RegExp(label))).toBe(control);
    }
    expect(screen.getByLabelText(/second position/i)).not.toBeRequired();
    expect(screen.getByLabelText(/third position/i)).not.toBeRequired();
    expect(screen.getByLabelText(/open to extra games/i)).not.toBeRequired();
  });

  it('saves a public draft in this tab and restores it after reload', async () => {
    const api = client(vi.fn());
    const currentPage = render(<RegisterPage client={api} eventId="e1" />);
    expect(await screen.findByText(/your draft is saved in this tab for up to 1 hour after your last change/i)).toBeInTheDocument();
    fireEvent.change(await screen.findByLabelText(/player first name/i), { target: { value: 'Ada' } });

    await waitFor(() => expect(JSON.parse(window.sessionStorage.getItem(publicDraftKey) ?? 'null')).toMatchObject({
      version: 1,
      form: { playerFirstName: 'Ada' },
    }));
    expect(window.localStorage.length).toBe(0);
    currentPage.unmount();

    render(<RegisterPage client={api} eventId="e1" />);
    expect(await screen.findByLabelText(/player first name/i)).toHaveValue('Ada');
    expect(await screen.findByRole('status')).toHaveTextContent(/restored your draft from this tab/i);
  });

  it.each([false, true])('expires from the last edit, not reload or metadata (edit again: %s)', async (editAgain) => {
    const t0 = 1_800_000_000_000;
    const now = vi.spyOn(Date, 'now').mockReturnValue(t0);
    const api = client(vi.fn());
    let page = render(<RegisterPage client={api} eventId="e1" />);
    fireEvent.change(await screen.findByLabelText(/player first name/i), { target: { value: 'Ada' } });
    expect(JSON.parse(sessionStorage.getItem(publicDraftKey)!).savedAt).toBe(t0);
    page.unmount();
    now.mockReturnValue(t0 + 50 * 60_000);
    page = render(<RegisterPage client={api} eventId="e1" />);
    expect(await screen.findByLabelText(/player first name/i)).toHaveValue('Ada');
    expect(JSON.parse(sessionStorage.getItem(publicDraftKey)!).savedAt).toBe(t0);
    if (editAgain) {
      now.mockReturnValue(t0 + 55 * 60_000);
      fireEvent.change(screen.getByLabelText(/player last name/i), { target: { value: 'Lovelace' } });
      expect(JSON.parse(sessionStorage.getItem(publicDraftKey)!).savedAt).toBe(t0 + 55 * 60_000);
    }
    page.unmount();
    now.mockReturnValue(t0 + 100 * 60_000);
    render(<RegisterPage client={api} eventId="e1" />);
    expect(await screen.findByLabelText(/player first name/i)).toHaveValue(editAgain ? 'Ada' : '');
    if (editAgain) expect(JSON.parse(sessionStorage.getItem(publicDraftKey)!).savedAt).toBe(t0 + 55 * 60_000);
    else expect(sessionStorage.getItem(publicDraftKey)).toBeNull();
  });

  it('clears a saved draft and its fields when the parent requests it', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<RegisterPage client={client(vi.fn())} eventId="e1" />);
    fireEvent.change(await screen.findByLabelText(/player first name/i), { target: { value: 'Ada' } });
    await waitFor(() => expect(window.sessionStorage.getItem(publicDraftKey)).not.toBeNull());
    fireEvent.click(screen.getByText('Privacy details'));
    fireEvent.click(screen.getByRole('button', { name: 'Clear saved draft and form' }));

    expect(confirm).toHaveBeenCalledWith('Clear the saved draft and all details entered in this tab?');
    expect(screen.getByLabelText(/player first name/i)).toHaveValue('');
    expect(window.sessionStorage.getItem(publicDraftKey)).toBeNull();
  });

  it('warns when this tab cannot clear its draft after registration', async () => {
    const register = vi.fn().mockResolvedValue({ status: 'received' });
    render(<RegisterPage client={client(register)} eventId="e1" />);
    await fillRegistrationForm();
    await waitFor(() => expect(window.sessionStorage.getItem(publicDraftKey)).not.toBeNull());
    const storedSession = window.sessionStorage;
    vi.stubGlobal('sessionStorage', {
      getItem: storedSession.getItem.bind(storedSession),
      setItem: storedSession.setItem.bind(storedSession),
      removeItem: () => { throw new DOMException('blocked', 'SecurityError'); },
      clear: storedSession.clear.bind(storedSession),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue to email verification' }));

    expect(await screen.findByRole('heading', { name: 'Confirm your email' })).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn’t confirm that the draft was cleared/i);
  });

  it('keeps the form usable when this browser blocks session storage', async () => {
    vi.stubGlobal('sessionStorage', {
      getItem: vi.fn(() => null),
      setItem: vi.fn(() => { throw new DOMException('blocked', 'SecurityError'); }),
      removeItem: vi.fn(),
      clear: vi.fn(),
    });
    render(<RegisterPage client={client(vi.fn())} eventId="e1" />);
    const firstName = await screen.findByLabelText(/player first name/i);
    fireEvent.change(firstName, { target: { value: 'Ada' } });

    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn’t save or clear a draft/i);
    expect(firstName).toHaveValue('Ada');
  });

  it('discards an expired public draft instead of restoring it', async () => {
    window.sessionStorage.setItem(publicDraftKey, JSON.stringify({
      version: 1,
      savedAt: Date.now() - 60 * 60 * 1000 - 1,
      form: {
        playerFirstName: 'Ada', playerLastName: '', dateOfBirth: '', parentName: '', parentEmail: '',
        parentMobile: '', memberAssociation: '', rank1Position: '', rank2Position: '', rank3Position: '',
        optInExtraPositions: false, parentAuthorityConfirmed: false, eligibilityConfirmed: false,
      },
    }));
    render(<RegisterPage client={client(vi.fn())} eventId="e1" />);

    expect(await screen.findByLabelText(/player first name/i)).toHaveValue('');
    expect(window.sessionStorage.getItem(publicDraftKey)).toBeNull();
  });

  it('reports all missing public registration fields before requesting registration', async () => {
    const register = vi.fn();
    render(<RegisterPage client={client(register)} eventId="e1" />);
    const submit = await screen.findByRole('button', { name: 'Continue to email verification' });
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);

    const summary = await screen.findByRole('alert');
    for (const label of [
      'Player first name', 'Player last name', 'Player date of birth', 'Parent or guardian name',
      'Parent or guardian email', 'Parent or guardian mobile', 'Member association', 'First position', 'Authority to provide player details', 'Eligibility confirmation',
    ]) {
      expect(within(summary).getByRole('link', { name: label })).toBeInTheDocument();
    }
    expect(register).not.toHaveBeenCalled();
  });

  it('does not cache Admin-assisted registration details in the browser', async () => {
    const api = client(vi.fn(), { getEvent: vi.fn().mockResolvedValue(adminEvent()) });
    render(<RegisterPage client={api} eventId="e1" adminAssisted />);
    fireEvent.change(await screen.findByLabelText(/player first name/i), { target: { value: 'Ada' } });

    expect(window.sessionStorage.length).toBe(0);
  });

  it('reports all missing Admin-assisted fields before sending a payment link', async () => {
    const dayOfRegistration = vi.fn();
    const api = client(vi.fn(), { getEvent: vi.fn().mockResolvedValue(adminEvent()), dayOfRegistration });
    render(<RegisterPage client={api} eventId="e1" adminAssisted />);
    const sendPaymentLink = await screen.findByRole('button', { name: 'Send next-step link' });
    await waitFor(() => expect(sendPaymentLink).toBeEnabled());
    fireEvent.click(sendPaymentLink);

    const summary = await screen.findByRole('alert');
    for (const label of [
      'Player first name', 'Player last name', 'Player date of birth', 'Parent or guardian name',
      'Parent or guardian email', 'Parent or guardian mobile', 'Member association', 'First position', 'Authority to provide player details', 'Eligibility confirmation',
    ]) {
      expect(within(summary).getByRole('link', { name: label })).toBeInTheDocument();
    }
    expect(dayOfRegistration).not.toHaveBeenCalled();
  });

  it('lists the eligibility criteria once, before data entry, and confirms them at the end', async () => {
    render(<RegisterPage client={client(vi.fn())} eventId="e1" />);
    const summary = await screen.findByRole('region', { name: 'Who can register' });
    const criteria = within(summary).getByRole('list');

    expect(within(criteria).getAllByRole('listitem')).toHaveLength(3);
    expect(within(criteria).getByText(/12–15 on 31 December 2027/i)).toBeInTheDocument();
    expect(within(criteria).getByText(/permanent player in a domestic or representative competition/i)).toBeInTheDocument();
    expect(within(criteria).getByText(/six association games in the date range published in the selection policy/i)).toBeInTheDocument();
    const confirmation = screen.getByRole('group', { name: 'Eligibility confirmation' });
    expect(within(confirmation).queryByRole('list')).not.toBeInTheDocument();
    expect(within(confirmation).getByLabelText(/I confirm the player meets the eligibility requirements/i)).toBeInTheDocument();
  });

  it('omits the selection-policy link when the event has no policy URL', async () => {
    const api = client(vi.fn(), { getPublicEvent: vi.fn().mockResolvedValue({ ...publicEvent(), policyUrl: null }) });
    render(<RegisterPage client={api} eventId="e1" />);

    await screen.findByRole('heading', { name: '15/U Ladies' });
    expect(screen.queryByRole('link', { name: /selection policy/i })).not.toBeInTheDocument();
  });

  it('requires an explicit first-position choice and explains the available positions', async () => {
    const register = vi.fn().mockResolvedValue({ status: 'received' });
    render(<RegisterPage client={client(register)} eventId="e1" />);

    const firstPosition = await screen.findByLabelText(/first position/i);
    expect(firstPosition).toHaveValue('');
    expect(firstPosition).toBeRequired();
    expect(screen.getByRole('option', { name: 'Choose a first position' })).toHaveValue('');
    expect(within(firstPosition).getByRole('option', { name: 'Goal shooter (GS)' })).toHaveValue('GS');
    await screen.findByRole('option', { name: 'MENA' });
    fireEvent.click(screen.getByRole('button', { name: 'Continue to email verification' }));

    const summary = await screen.findByRole('alert');
    expect(summary).toHaveTextContent('First position');
    expect(screen.getByText('Choose a first position for the player.')).toBeInTheDocument();
    expect(register).not.toHaveBeenCalled();
  });

  it('prevents the same position from being selected in multiple ranks', async () => {
    render(<RegisterPage client={client(vi.fn())} eventId="e1" />);
    const first = await screen.findByLabelText(/first position/i);
    const second = screen.getByLabelText(/second position/i);
    const third = screen.getByLabelText(/third position/i);
    fireEvent.change(second, { target: { value: 'GA' } });
    fireEvent.change(third, { target: { value: 'WA' } });

    expect(within(first).getByRole('option', { name: 'Goal attack (GA)' })).toBeDisabled();
    expect(within(first).getByRole('option', { name: 'Wing attack (WA)' })).toBeDisabled();
    expect(within(second).getByRole('option', { name: 'Wing attack (WA)' })).toBeDisabled();
    expect(within(second).getByRole('option', { name: 'Goal attack (GA)' })).not.toBeDisabled();
    expect(first).toHaveValue('');
    expect(second).toHaveValue('GA');
    expect(third).toHaveValue('WA');
    expect(screen.getByText(/each position can be chosen once/i)).toBeInTheDocument();
  });

  it('keeps a concise collection notice before player and parent details and preserves full privacy information', async () => {
    render(<RegisterPage client={client(vi.fn())} eventId="e1" />);
    const notice = await screen.findByRole('region', { name: 'How we use these details' });
    expect(within(notice).getByText(/Stripe handles card details/i)).toBeInTheDocument();
    const privacySummary = within(notice).getByText('Privacy details');
    const privacyDetails = privacySummary.closest('details')!;
    expect(privacyDetails).not.toHaveAttribute('open');
    expect(within(privacyDetails).getByText(/Google\/Gmail, the VPS hosting provider and Backblaze/i)).toBeInTheDocument();
    expect(privacyDetails.querySelector('a[href^="mailto:"]')).toHaveAttribute('href', expect.stringContaining('Privacy%20request'));
    const firstField = await screen.findByLabelText(/player first name/i);
    expect(notice.compareDocumentPosition(firstField) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows who can register before data entry', async () => {
    render(<RegisterPage client={client(vi.fn())} eventId="e1" />);

    const summary = await screen.findByRole('region', { name: 'Who can register' });
    expect(within(summary).getByText(/Age: 12–15 on 31 December 2027/i)).toBeInTheDocument();
    expect(within(summary).getByText(/Permanent player in a domestic or representative competition at a Chisholm Region member association/i)).toBeInTheDocument();
    expect(within(summary).getByText(/at least six association games in the date range published in the selection policy/i)).toBeInTheDocument();

    const firstField = await screen.findByLabelText(/player first name/i);
    expect(summary.compareDocumentPosition(firstField) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const draftNotice = screen.getByText(/your draft is saved in this tab.*anyone with access.*it clears when this tab closes/i);
    expect(draftNotice.compareDocumentPosition(firstField) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const privacySummary = screen.getByText('Privacy details');
    expect(privacySummary.closest('details')).not.toHaveAttribute('open');
    expect(privacySummary.compareDocumentPosition(firstField) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(firstField.compareDocumentPosition(screen.getByRole('link', { name: 'Selection policy (new tab)' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('groups registration details with the eligibility confirmation last', async () => {
    render(<RegisterPage client={client(vi.fn())} eventId="e1" />);

    expect(await screen.findByRole('group', { name: 'Player details' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Parent or guardian details' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Position preferences' })).toBeInTheDocument();
    const eligibility = screen.getByRole('group', { name: 'Eligibility confirmation' });
    expect(screen.getByRole('region', { name: 'Who can register' })).toBeInTheDocument();
    expect(within(eligibility).getByLabelText(/I confirm the player meets the eligibility requirements/i)).toBeInTheDocument();
  });

  it('shows the event date in the same Australian long-date format as the home listing', async () => {
    render(<RegisterPage client={client(vi.fn())} eventId="e1" />);

    expect(await screen.findByText(/12 September 2026 at SNC/)).toBeInTheDocument();
    expect(screen.queryByText(/2026-09-12 at SNC/)).not.toBeInTheDocument();
  });

  it('uses the Admin event and day-of endpoint, and explains payment is still pending', async () => {
    const register = vi.fn();
    const dayOfRegistration = vi.fn().mockResolvedValue({ status: 'received', nextStep: 'verify-email' });
    const getPublicEvent = vi.fn();
    const getEvent = vi.fn().mockResolvedValue(adminEvent());
    const api = client(register, { getPublicEvent, getEvent, dayOfRegistration });
    render(<RegisterPage client={api} eventId="e1" adminAssisted />);

    expect(await screen.findByRole('heading', { name: '15/U Ladies' })).toBeInTheDocument();
    await fillRegistrationForm();
    expect(screen.getByRole('button', { name: 'Send next-step link' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send next-step link' }));

    const confirmationHeading = await screen.findByRole('heading', { name: 'Confirm your email' });
    expect(screen.getByText(/isn’t complete until the email is verified and payment is confirmed/i)).toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toBe(confirmationHeading));
    expect(getEvent).toHaveBeenCalledWith('e1');
    expect(getPublicEvent).not.toHaveBeenCalled();
    expect(dayOfRegistration).toHaveBeenCalledWith('e1', expect.objectContaining({
      playerFirstName: 'Ada', parentEmail: 'anne@example.com', eligibilityConfirmed: true,
    }));
    expect(register).not.toHaveBeenCalled();
  });

  it('retains Admin form details after the email confirmation send fails', async () => {
    const dayOfRegistration = vi.fn().mockRejectedValueOnce({ status: 503, message: 'email_verification_unavailable' })
      .mockResolvedValueOnce({ status: 'received', nextStep: 'verify-email' });
    const api = client(vi.fn(), { getEvent: vi.fn().mockResolvedValue(adminEvent()), dayOfRegistration });
    render(<RegisterPage client={api} eventId="e1" adminAssisted />);
    await fillRegistrationForm();
    fireEvent.click(screen.getByRole('button', { name: 'Send next-step link' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn’t send the email confirmation link/i);
    expect(screen.getByLabelText(/player first name/i)).toHaveValue('Ada');
    expect(screen.getByLabelText(/parent or guardian email/i)).toHaveValue('anne@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Send next-step link' }));
    expect(await screen.findByRole('heading', { name: 'Confirm your email' })).toBeInTheDocument();
    expect(dayOfRegistration).toHaveBeenCalledTimes(2);
  });

  it('shows a non-sensitive duplicate message for an already registered player', async () => {
    const dayOfRegistration = vi.fn().mockRejectedValue({ status: 409, message: 'already_registered' });
    const api = client(vi.fn(), { getEvent: vi.fn().mockResolvedValue(adminEvent()), dayOfRegistration });
    render(<RegisterPage client={api} eventId="e1" adminAssisted />);
    await fillRegistrationForm();
    fireEvent.click(screen.getByRole('button', { name: 'Send next-step link' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/this player is already registered/i);
    expect(alert.textContent).not.toMatch(/anne@example.com|Ada Lovelace/);
  });

  it('loads only active associations and displays eligibility, privacy and policy information', async () => {
    render(<RegisterPage client={client(vi.fn())} eventId="e1" />);
    const association = await screen.findByLabelText(/member association/i);
    expect(association.tagName).toBe('SELECT');
    expect(screen.getByRole('option', { name: 'MENA' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Old Club' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Who can register' })).toBeInTheDocument();
    expect(screen.getAllByText(/permanent player in a domestic or representative competition/i)).toHaveLength(1);
    const policyLink = screen.getByRole('link', { name: 'Selection policy (new tab)' });
    expect(policyLink).toHaveAttribute('href', publicEvent().policyUrl);
    expect(policyLink).toHaveAttribute('target', '_blank');
    expect(policyLink).toHaveAttribute('rel', 'noreferrer');
    const privacyDetails = screen.getByText('Privacy details');
    expect(privacyDetails.closest('details')).not.toHaveAttribute('open');
    fireEvent.click(privacyDetails);
    expect(screen.getByText(/volunteers can’t see parent contact details/i)).toBeInTheDocument();
    expect(screen.getByText(/four calendar years after the event date.*Payment\/tax records may be kept separately for longer.*Gmail Sent copies are outside this retention schedule/i)).toBeInTheDocument();
  });

  it('associates server field errors with controls and focuses the error summary', async () => {
    const register = vi.fn().mockRejectedValue({ status: 400, fields: ['dateOfBirth', 'rank2Position', 'memberAssociation'] });
    render(<RegisterPage client={client(register)} eventId="e1" />);
    await fillRegistrationForm();
    fireEvent.change(screen.getByLabelText(/player date of birth/i), { target: { value: '2011-04-02' } });
    fireEvent.change(screen.getByLabelText(/second position/i), { target: { value: 'WA' } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Continue to email verification' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Continue to email verification' }));

    const summary = await screen.findByRole('alert');
    expect(summary).toHaveAttribute('tabindex', '-1');
    await waitFor(() => expect(document.activeElement).toBe(summary));
    for (const field of ['dateOfBirth', 'rank2Position', 'memberAssociation']) {
      const control = document.getElementById(field)!;
      expect(control).toHaveAttribute('aria-invalid', 'true');
      expect(control).toHaveAttribute('aria-describedby', `${field}-error`);
    }
    expect(screen.getByLabelText(/player first name/i)).toHaveValue('Ada');
    expect(screen.getByLabelText(/member association/i)).toHaveValue('MENA');
  });

  it('stores public drafts only in this tab and warns that closing it clears the draft', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    const localSetItem = vi.spyOn(window.localStorage, 'setItem');
    render(<RegisterPage client={client(vi.fn())} eventId="e1" />);

    const emptyUnload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(emptyUnload);
    expect(emptyUnload.defaultPrevented).toBe(false);
    const firstName = await screen.findByLabelText(/player first name/i);
    fireEvent.change(firstName, { target: { value: 'Ada' } });
    const dirtyUnload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(dirtyUnload);
    expect(dirtyUnload.defaultPrevented).toBe(true);
    await waitFor(() => expect(window.sessionStorage.getItem(publicDraftKey)).not.toBeNull());
    expect(localSetItem).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('link', { name: 'Leave registration' }));
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/draft is saved in this tab/i)));
    expect(screen.getByLabelText(/player first name/i)).toHaveValue('Ada');
    fireEvent.click(screen.getByRole('link', { name: 'Leave registration' }));
    expect(await screen.findByRole('heading', { name: 'Left registration' })).toBeInTheDocument();
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it('preserves entered values after a transient provider failure and allows retry', async () => {
    const register = vi.fn().mockRejectedValueOnce(new Error('network error')).mockResolvedValueOnce({ status: 'received' });
    render(<RegisterPage client={client(register)} eventId="e1" />);
    await fillRegistrationForm();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Continue to email verification' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Continue to email verification' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn’t start the registration/i);
    expect(screen.getByLabelText(/player first name/i)).toHaveValue('Ada');
    expect(screen.getByLabelText(/parent or guardian email/i)).toHaveValue('anne@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Continue to email verification' }));
    expect(await screen.findByRole('heading', { name: 'Confirm your email' })).toBeInTheDocument();
    expect(register).toHaveBeenCalledTimes(2);
  });


  it('moves focus to a submit error so it is not left off screen', async () => {
    render(<RegisterPage client={client(vi.fn().mockRejectedValue({ status: 500 }))} eventId="e1" />);
    await fillRegistrationForm();
    fireEvent.click(screen.getByRole('button', { name: 'Continue to email verification' }));
    const alert = await screen.findByRole('alert');
    await waitFor(() => expect(document.activeElement).toBe(alert));
  });

  it('does not offer the Admin browser a family’s contacts for autofill', async () => {
    const api = client(vi.fn(), { getEvent: vi.fn().mockResolvedValue(adminEvent()) });
    render(<RegisterPage client={api} eventId="e1" adminAssisted />);
    for (const label of [/parent or guardian name/i, /parent or guardian email/i, /parent or guardian mobile/i]) {
      expect(await screen.findByLabelText(label)).toHaveAttribute('autocomplete', 'off');
    }
  });
});
