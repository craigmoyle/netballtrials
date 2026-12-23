import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ReleaseNotesPage } from './ReleaseNotesPage';
import { releaseNotes } from './release-notes';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('lists releases that share a date without duplicate keys', () => {
  const error = vi.spyOn(console, 'error');
  render(<MemoryRouter><ReleaseNotesPage /></MemoryRouter>);
  expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(releaseNotes.length);
  expect(error).not.toHaveBeenCalled();
});
