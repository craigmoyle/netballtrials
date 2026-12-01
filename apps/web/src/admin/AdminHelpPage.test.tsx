import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AdminHelpPage } from './AdminHelpPage';
import { ReleaseNotesPage } from './ReleaseNotesPage';
import { releaseNotes } from './release-notes';

describe('AdminHelpPage', () => {
  it('covers core Admin workflows and links directly to the relevant screens', () => {
    render(<MemoryRouter><AdminHelpPage /></MemoryRouter>);
    expect(screen.getByRole('heading', { name: 'Admin help' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Events and registrations' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Planning and printing' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Communications' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Settings and Admin access' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View registration totals' })).toHaveAttribute('href', '/admin/registrations');
    expect(screen.getByRole('link', { name: 'Open Settings' })).toHaveAttribute('href', '/admin/settings');
    expect(screen.getByRole('link', { name: 'Open Club audit log' })).toHaveAttribute('href', '/admin/audit-log');

    expect(screen.getByRole('link', { name: 'Release notes' })).toHaveAttribute('href', '/admin/help/release-notes');
    expect(screen.queryByText(releaseNotes[0].title)).not.toBeInTheDocument();
  });

  it('keeps release notes in a separate, linked Help page', () => {
    render(<MemoryRouter><ReleaseNotesPage /></MemoryRouter>);

    expect(screen.getByRole('heading', { name: 'Release notes', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Admin help' })).toHaveAttribute('href', '/admin/help');
    expect(screen.getByRole('heading', { name: releaseNotes[0].title })).toBeInTheDocument();
    expect(screen.getByText(/Recent changes that affect how you run trials/i)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /#35/ })).not.toBeInTheDocument();
  });
});
