import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { EventWorkflowNav } from './EventWorkflowNav';

afterEach(() => { cleanup(); });

describe('EventWorkflowNav', () => {
  it.each([
    ['/admin/events/e1/games', 'Full Game List'],
    ['/admin/events/e1/games?view=statistics', 'Player Statistics'],
    ['/admin/events/e1/games?view=reference', 'Player Reference'],
    ['/admin/events/e1/round-sheets', 'Round handouts'],
  ])('links the %s route to its Plan view', (path, label) => {
    render(<MemoryRouter initialEntries={[path]}><EventWorkflowNav eventId="e1" /></MemoryRouter>);
    const nav = screen.getByRole('navigation', { name: 'Event workflows' });
    const plan = within(nav).getByRole('group', { name: 'Plan' });
    expect(within(plan).getByRole('link', { name: label })).toHaveAttribute('aria-current', 'page');
  });

  it.each([
    ['/admin/events/e1/check-in', 'Admin check-in'],
    ['/admin/events/e1/day-of-registration', 'Day-of registration'],
  ])('marks the current special trial-day route %s', (path, label) => {
    render(<MemoryRouter initialEntries={[path]}><EventWorkflowNav eventId="e1" /></MemoryRouter>);
    const nav = screen.getByRole('navigation', { name: 'Event workflows' });
    const trialDayGroup = within(nav).getByRole('group', { name: 'Trial day' });

    expect(within(trialDayGroup).getByRole('link', { name: label })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('button', { name: `Event tools: ${label}` })).toBeInTheDocument();
  });

  it('groups overview, people, plan, trial-day, and communication workflows and marks the current route', () => {
    render(
      <MemoryRouter initialEntries={['/admin/events/e1/operations']}>
        <EventWorkflowNav eventId="e1" />
      </MemoryRouter>,
    );
    const nav = screen.getByRole('navigation', { name: 'Event workflows' });
    const eventGroup = within(nav).getByRole('group', { name: 'Overview' });
    const registrationGroup = within(nav).getByRole('group', { name: 'People' });
    const planningGroup = within(nav).getByRole('group', { name: 'Plan' });
    const trialDayGroup = within(nav).getByRole('group', { name: 'Trial day' });
    const communicationsGroup = within(nav).getByRole('group', { name: 'Communications' });

    expect(within(eventGroup).getByRole('link', { name: 'Event settings' })).toHaveAttribute('href', '/admin/events/e1');
    expect(within(eventGroup).getByRole('link', { name: 'Event operations' })).toHaveAttribute('aria-current', 'page');
    expect(within(registrationGroup).getByRole('link', { name: 'Roster and export' })).toBeInTheDocument();
    expect(within(registrationGroup).getByRole('link', { name: 'Needs attention' })).toHaveAttribute('href', '/admin/events/e1/review');
    expect(within(registrationGroup).queryByRole('link', { name: 'Incomplete registrations' })).not.toBeInTheDocument();
    expect(within(planningGroup).getByRole('link', { name: 'Plan rounds' })).toBeInTheDocument();
    expect(within(planningGroup).getByRole('link', { name: 'Full Game List' })).toHaveAttribute('href', '/admin/events/e1/games');
    expect(within(planningGroup).queryByRole('link', { name: 'Position View' })).not.toBeInTheDocument();
    expect(within(planningGroup).getByRole('link', { name: 'Player Statistics' })).toHaveAttribute('href', '/admin/events/e1/games?view=statistics');
    expect(within(planningGroup).getByRole('link', { name: 'Player Reference' })).toHaveAttribute('href', '/admin/events/e1/games?view=reference');
    expect(within(planningGroup).getByRole('link', { name: 'Round handouts' })).toHaveAttribute('href', '/admin/events/e1/round-sheets');
    expect(within(planningGroup).getByRole('link', { name: 'Print selector sheets' })).toBeInTheDocument();
    expect(within(communicationsGroup).getByRole('link', { name: 'Event communications' })).toHaveAttribute('href', '/admin/events/e1/communications');
    expect(within(trialDayGroup).getByRole('link', { name: 'Admin check-in' })).toHaveAttribute('href', '/admin/events/e1/check-in');
    expect(within(trialDayGroup).getByRole('link', { name: 'Day-of registration' })).toHaveAttribute('href', '/admin/events/e1/day-of-registration');
    expect(within(trialDayGroup).getByRole('link', { name: 'Volunteer check-in' })).toHaveAttribute('href', '/check-in?eventId=e1');
    const toggle = screen.getByRole('button', { name: 'Event tools: Event operations' });
    const links = nav.querySelector('#event-workflow-links')!;
    expect(links).toHaveClass('event-workflow-grid');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(links).toHaveClass('is-open');
    for (const label of ['Event settings', 'Roster and export', 'Needs attention', 'Plan rounds', 'Full Game List', 'Player Statistics', 'Player Reference', 'Round handouts', 'Print selector sheets', 'Event communications', 'Volunteer check-in']) {
      expect(within(nav).getByRole('link', { name: label })).toBeInTheDocument();
    }
  });
});
