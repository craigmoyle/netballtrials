import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PublicSiteFooter } from '../SiteNavigation';
import { PrivacyPage } from './PrivacyPage';

afterEach(cleanup);

describe('privacy notice', () => {
  it('says what is collected, how long it is kept and how to complain', () => {
    render(<PrivacyPage />);
    expect(screen.getByRole('heading', { level: 1, name: 'Privacy notice' })).toBeInTheDocument();
    const text = document.body.textContent ?? '';
    for (const fact of ['date of birth', '30 days', 'four calendar years', 'a week after the trial', 'outside Australia', 'chisholmnetball@gmail.com']) expect(text).toContain(fact);
    expect(screen.getByRole('link', { name: /oaic\.gov\.au/i })).toBeInTheDocument();
  });

  it('is linked from every public page footer', () => {
    render(<MemoryRouter><PublicSiteFooter /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Privacy notice (new tab)' })).toHaveAttribute('href', '/privacy');
  });
});
