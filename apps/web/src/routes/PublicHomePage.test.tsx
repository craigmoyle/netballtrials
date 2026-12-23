import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient as Client } from '../api/client';
import { PublicHomePage } from './PublicHomePage';

afterEach(cleanup);

describe('PublicHomePage privacy callout', () => {
  it('links to the privacy notice and a request address, even when trials fail to load', async () => {
    const client = { listPublicEvents: vi.fn().mockRejectedValue(new Error('offline')) } as unknown as Client;
    render(<MemoryRouter><PublicHomePage client={client} /></MemoryRouter>);
    await screen.findByRole('alert');

    expect(screen.getByRole('heading', { name: 'Privacy & Child Data Protection' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in to Manage registrations' })).toHaveAttribute('href', '/manage-registration');
    expect(screen.getByRole('link', { name: 'Read the full Privacy notice' })).toHaveAttribute('href', '/privacy');
    expect(screen.getByRole('link', { name: 'Email chisholmnetball@gmail.com' })).toHaveAttribute('href', 'mailto:chisholmnetball@gmail.com?subject=Privacy%20request');
  });
});
