import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ParentRegistrationDTO } from '@netball-trials/types';
import type { ApiClient as Client } from '../api/client';
import { ParentAccessPage } from './ParentAccessPage';

function registration(id: string, playerName: string): ParentRegistrationDTO {
  const [playerFirstName, ...lastParts] = playerName.split(' ');
  return {
    id,
    playerFirstName,
    playerLastName: lastParts.join(' '),
    playerName,
    dateOfBirth: '2012-04-02',
    parentName: 'Anne Parent',
    parentEmail: 'parent@example.test',
    parentMobile: '0400000000',
    memberAssociation: 'MENA',
    rank1Position: 'GS',
    rank2Position: null,
    rank3Position: null,
    optInExtraPositions: false,
    status: 'PENDING',
    amountCents: 3500,
    currency: 'aud',
    number: null,
    checkedInAt: null,
    ageFlagged: false,
    createdAt: '2026-10-28T00:00:00.000Z',
    expiresAt: new Date(Date.now() + 24 * 60 * 60_000).toISOString(),
    parentEmailVerifiedAt: '2026-10-28T00:00:00.000Z',
    parentFollowUpSentAt: null,
    canEdit: true,
    canWithdraw: true,
    canContinueCheckout: true,
    ticketPath: null,
    event: {
      id: `event-${id}`,
      name: 'E2E 15/U Ladies',
      eventDate: '2027-09-12',
      venue: 'SNC',
      startTime: '08:30',
      gameStartTime: '09:00',
      status: 'OPEN',
    },
  };
}

function mockClient(overrides: Record<string, unknown> = {}) {
  return {
    listParentRegistrations: vi.fn().mockRejectedValue({ status: 401 }),
    requestParentAccessLink: vi.fn().mockResolvedValue(undefined),
    verifyParentAccessToken: vi.fn().mockResolvedValue(undefined),
    confirmParentEmailChange: vi.fn().mockResolvedValue(undefined),
    updateParentRegistration: vi.fn(),
    withdrawParentRegistration: vi.fn(),
    continueParentCheckout: vi.fn(),
    completeFakePayment: vi.fn(),
    requestParentEmailChange: vi.fn(),
    logoutParent: vi.fn(),
    listPublicAssociations: vi.fn().mockResolvedValue([{ id: 'm', name: 'MENA' }, { id: 'w', name: 'Waverley' }]),
    ...overrides,
  } as unknown as Client;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ParentAccessPage', () => {
  it('says payment has closed once the trial is over', async () => {
    const base = registration('r1', 'Ada Lovelace');
    const over = { ...base, status: 'EXPIRED' as const, canEdit: false, canWithdraw: false, canContinueCheckout: false, event: { ...base.event, eventDate: '2020-09-12' } };
    render(<MemoryRouter initialEntries={['/manage-registration']}><ParentAccessPage client={mockClient({ listParentRegistrations: vi.fn().mockResolvedValue([over]) })} /></MemoryRouter>);
    expect(await screen.findByText(/This trial is over, so you can’t pay for it now/)).toBeInTheDocument();
    expect(screen.queryByText(/get a new payment link/)).not.toBeInTheDocument();
  });

  it('shows the registration details after editing has closed', async () => {
    const closed = { ...registration('r1', 'Ada Lovelace'), canEdit: false, canWithdraw: false, canContinueCheckout: false, status: 'PAID' as const };
    render(<MemoryRouter initialEntries={['/manage-registration']}><ParentAccessPage client={mockClient({ listParentRegistrations: vi.fn().mockResolvedValue([closed]) })} /></MemoryRouter>);

    const details = (await screen.findByText('Registration details')).closest('details')!;
    for (const value of ['2 April 2012', 'MENA', 'Anne Parent', 'parent@example.test', '0400000000']) expect(details).toHaveTextContent(value);
    expect(screen.getByText(/Editing has closed/)).toBeInTheDocument();
    expect(screen.queryByText(/inactive/)).not.toBeInTheDocument();
  });

  it('sends date of birth and association only when the parent changes them', async () => {
    const ada = registration('r1', 'Ada Lovelace');
    const update = vi.fn().mockResolvedValue(ada);
    render(<MemoryRouter initialEntries={['/manage-registration']}><ParentAccessPage client={mockClient({ listParentRegistrations: vi.fn().mockResolvedValue([ada]), updateParentRegistration: update })} /></MemoryRouter>);

    await screen.findByRole('option', { name: 'Waverley' });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update.mock.calls[0][1]).not.toHaveProperty('dateOfBirth');
    expect(update.mock.calls[0][1]).not.toHaveProperty('memberAssociation');

    await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled());
    fireEvent.change(screen.getByLabelText('Player date of birth'), { target: { value: '2012-05-04' } });
    fireEvent.change(screen.getByLabelText('Member association'), { target: { value: 'Waverley' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(update).toHaveBeenLastCalledWith('r1', expect.objectContaining({ dateOfBirth: '2012-05-04', memberAssociation: 'Waverley' })));
  });

  it('uses the same neutral response whether or not an address has registrations', async () => {
    const api = mockClient();
    render(<MemoryRouter initialEntries={['/manage-registration']}><ParentAccessPage client={api} /></MemoryRouter>);

    await screen.findByLabelText('Parent or guardian email');
    fireEvent.change(screen.getByLabelText('Parent or guardian email'), { target: { value: 'unknown@example.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));
    expect(await screen.findByRole('status')).toHaveTextContent(/if this email matches a registration/i);
    expect(api.requestParentAccessLink).toHaveBeenCalledWith('unknown@example.test');
  });

  it('rejects a no-op email change without sending a link', async () => {
    const requestParentEmailChange = vi.fn();
    const api = mockClient({ listParentRegistrations: vi.fn().mockResolvedValue([registration('one', 'Ada Lovelace')]), requestParentEmailChange });
    render(<MemoryRouter initialEntries={['/manage-registration']}><ParentAccessPage client={api} /></MemoryRouter>);

    fireEvent.change(await screen.findByLabelText('New email address'), { target: { value: 'PARENT@example.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send confirmation link' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/different from the current one/i);
    expect(requestParentEmailChange).not.toHaveBeenCalled();
  });

  it('requires confirmation before withdrawal and states that there is no refund', async () => {
    const row = registration('one', 'Ada Lovelace');
    const withdrawParentRegistration = vi.fn().mockResolvedValue({ ...row, status: 'WITHDRAWN', canWithdraw: false, canEdit: false });
    const api = mockClient({ listParentRegistrations: vi.fn().mockResolvedValue([row]), withdrawParentRegistration });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<MemoryRouter initialEntries={['/manage-registration']}><ParentAccessPage client={api} /></MemoryRouter>);

    fireEvent.click(await screen.findByRole('button', { name: 'Withdraw registration' }));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('No automatic refund will be issued'));
    expect(withdrawParentRegistration).toHaveBeenCalledWith('one');
    expect((await screen.findAllByText(/No automatic refund was issued/i)).length).toBeGreaterThan(0);
  });

  it('distinguishes a failed payment and offers a new attempt while registration is open', async () => {
    const failed = { ...registration('one', 'Ada Lovelace'), status: 'FAILED' as const, canEdit: false, canWithdraw: false, canContinueCheckout: false };
    const api = mockClient({ listParentRegistrations: vi.fn().mockResolvedValue([failed]) });
    render(<MemoryRouter initialEntries={['/manage-registration']}><ParentAccessPage client={api} /></MemoryRouter>);

    expect(await screen.findByText('Payment failed. This registration isn’t complete.')).toBeInTheDocument();
    expect(screen.getByText(/contact the club to get a new payment link for this registration/i)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Start a new registration' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Continue to payment' })).not.toBeInTheDocument();
  });

  it('shows DUPLICATE as a terminal record rather than pending payment', async () => {
    const duplicate = { ...registration('one', 'Ada Lovelace'), status: 'DUPLICATE' as const, canEdit: false, canWithdraw: false, canContinueCheckout: false };
    render(<MemoryRouter initialEntries={['/manage-registration']}><ParentAccessPage client={mockClient({ listParentRegistrations: vi.fn().mockResolvedValue([duplicate]) })} /></MemoryRouter>);

    expect(await screen.findByText('Duplicate registration. The other registration we kept is the active one.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Continue to payment' })).not.toBeInTheDocument();
  });

  it('keeps the session open and surfaces automatic Checkout failure', async () => {
    const api = mockClient({
      listParentRegistrations: vi.fn().mockResolvedValue([registration('one', 'Ada Lovelace')]),
      verifyParentAccessToken: vi.fn().mockResolvedValue({ status: 'signed_in', checkout_status: 'failed' }),
    });
    render(<MemoryRouter initialEntries={['/manage-registration/verify#token=single-use-token']}><ParentAccessPage client={api} /></MemoryRouter>);

    fireEvent.change(await screen.findByLabelText('Player date of birth'), { target: { value: '2012-04-02' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm email and continue' }));

    expect(await screen.findByText(/couldn’t set up your payment/i)).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Ada Lovelace · E2E 15/U Ladies' })).toBeInTheDocument();
  });

  it('keeps the portal open when server sign-out fails', async () => {
    const api = mockClient({
      listParentRegistrations: vi.fn().mockResolvedValue([registration('one', 'Ada Lovelace')]),
      logoutParent: vi.fn().mockRejectedValue(new Error('network error')),
    });
    render(<MemoryRouter initialEntries={['/manage-registration']}><ParentAccessPage client={api} /></MemoryRouter>);

    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn’t confirm that you’re signed out/i);
    expect(screen.getByRole('heading', { name: 'Ada Lovelace · E2E 15/U Ladies' })).toBeInTheDocument();
  });

  it('requires an explicit Continue step, then shows every registration linked to the email', async () => {
    const siblings = [registration('one', 'Ada Lovelace'), registration('two', 'Grace Hopper')];
    const api = mockClient({ listParentRegistrations: vi.fn().mockResolvedValue(siblings) });
    render(<MemoryRouter initialEntries={['/manage-registration/verify#token=single-use-token&action=sign-in']}><ParentAccessPage client={api} /></MemoryRouter>);

    expect(await screen.findByRole('heading', { name: 'Sign in to manage registrations' })).toBeInTheDocument();
    expect(api.verifyParentAccessToken).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in and continue' }));

    expect(await screen.findByRole('heading', { name: 'Manage registrations' })).toBeInTheDocument();
    expect(api.verifyParentAccessToken).toHaveBeenCalledWith('single-use-token');
    expect(await screen.findByRole('heading', { name: 'Ada Lovelace · E2E 15/U Ladies' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Grace Hopper · E2E 15/U Ladies' })).toBeInTheDocument();
    await waitFor(() => expect(api.listParentRegistrations).toHaveBeenCalled());
  });

  it('reports a failed save beside the registration and names the field at fault', async () => {
    const rows = [registration('one', 'Ada Lovelace'), registration('two', 'Grace Hopper')];
    const updateParentRegistration = vi.fn().mockRejectedValue({ status: 400, message: 'validation_failed', fields: ['parentMobile'] });
    const api = mockClient({ listParentRegistrations: vi.fn().mockResolvedValue(rows), updateParentRegistration });
    render(<MemoryRouter initialEntries={['/manage-registration']}><ParentAccessPage client={api} /></MemoryRouter>);

    fireEvent.click((await screen.findAllByRole('button', { name: 'Save changes' }))[1]);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/mobile number using only digits/i);
    expect(alert).not.toHaveTextContent(/position/i);
    const second = screen.getByRole('heading', { name: /grace hopper/i }).closest('section')!;
    expect(second).toContainElement(alert);
    expect(second.querySelector('input[type=tel]')).toHaveAttribute('aria-invalid', 'true');
  });

  it('shows the sign-in form again when a fresh link is requested', async () => {
    const api = mockClient({
      verifyParentAccessToken: vi.fn().mockRejectedValue({ status: 404 }),
      listParentRegistrations: vi.fn().mockRejectedValue({ status: 401 }),
    });
    render(<MemoryRouter initialEntries={['/manage-registration/verify#token=expired-token&action=sign-in']}><ParentAccessPage client={api} /></MemoryRouter>);

    fireEvent.click(await screen.findByRole('button', { name: 'Sign in and continue' }));
    fireEvent.click(await screen.findByRole('link', { name: 'Request a fresh link' }));
    expect(await screen.findByLabelText('Parent or guardian email')).toBeInTheDocument();
  });

  it('sends the date of birth with a confirmation link and explains a mismatch', async () => {
    const verifyParentAccessToken = vi.fn().mockRejectedValue({ status: 400, message: 'date_of_birth_mismatch' });
    const api = mockClient({ verifyParentAccessToken });
    render(<MemoryRouter initialEntries={['/manage-registration/verify#token=single-use-token']}><ParentAccessPage client={api} /></MemoryRouter>);

    fireEvent.change(await screen.findByLabelText('Player date of birth'), { target: { value: '2012-04-03' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm email and continue' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/doesn’t match/i);
    expect(verifyParentAccessToken).toHaveBeenCalledWith('single-use-token', '2012-04-03');
    expect(screen.queryByRole('link', { name: 'Request a fresh link' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm email and continue' })).toBeEnabled();
  });
});
