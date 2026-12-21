import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import type { EventDTO } from '@netball-trials/types';
import type { ApiClient as Client } from '../api/client';
import { formatTrialDate } from '../formatTrialDate';
import { GAME_VIEWS } from '../planner/game-views';

type Workflow = { id: string; label: string; path: string; search?: string };
type WorkflowGroup = { label: string; workflows: Workflow[] };

const workflowGroups: WorkflowGroup[] = [
  {
    label: 'Overview',
    workflows: [
      { id: 'settings', label: 'Event settings', path: '' },
      { id: 'operations', label: 'Event operations', path: '/operations' },
    ],
  },
  {
    label: 'People',
    workflows: [
      { id: 'roster', label: 'Roster and export', path: '/roster' },
      { id: 'review', label: 'Needs attention', path: '/review' },
    ],
  },
  {
    label: 'Plan',
    workflows: [
      { id: 'plan', label: 'Plan rounds', path: '/plan' },
      ...GAME_VIEWS.map((view) => ({ id: `games-${view.id}`, label: view.label, path: '/games', search: view.search })),
      { id: 'round-sheets', label: 'Round handouts', path: '/round-sheets' },
      { id: 'sheets', label: 'Print selector sheets', path: '/sheets' },
    ],
  },
  {
    label: 'Trial day',
    workflows: [
      { id: 'admin-check-in', label: 'Admin check-in', path: '/check-in' },
      { id: 'day-of-registration', label: 'Day-of registration', path: '/day-of-registration' },
    ],
  },
  {
    label: 'Communications',
    workflows: [
      { id: 'messages', label: 'Event communications', path: '/communications' },
    ],
  },
];

const workflows = workflowGroups.flatMap((group) => group.workflows);
type Props = { eventId: string; client?: Client };

export function EventWorkflowNav({ eventId, client }: Props) {
  const [event, setEvent] = useState<EventDTO | null>(null);
  const { pathname, search } = useLocation();
  // The menu is open only for the location it was opened at, so navigating closes it with no effect to race.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const locationKey = `${pathname}${search}`;
  const open = openAt === locationKey;
  const basePath = `/admin/events/${eventId}`;
  const path = pathname.replace(/\/$/, '');
  const current = path === basePath && !search
    ? 'settings'
    : workflows.find(({ path: suffix, search: targetSearch }) =>
      suffix !== '' && path === `${basePath}${suffix}` && (targetSearch ?? '') === search,
    )?.id
      ?? (path === `${basePath}/messages` ? 'messages' : null)
      ?? (path.startsWith(`${basePath}/sheets/`) ? 'sheets' : null);
  const currentLabel = workflows.find((workflow) => workflow.id === current)?.label ?? null;
  const currentGroup = workflowGroups.find((group) => group.workflows.some((workflow) => workflow.id === current))?.label ?? 'Event workflow';

  useEffect(() => {
    if (!client) return;
    let active = true;
    setEvent(null);
    const pending = client.getEvent(eventId);
    if (pending) pending.then((loaded) => { if (active) setEvent(loaded); }).catch(() => undefined);
    return () => { active = false; };
  }, [client, eventId]);

  return (
    <nav aria-label="Event workflows" className="event-workflow-nav">
      <div className="event-workflow-masthead"><div><strong>{event?.name ?? currentGroup}</strong><span>{event ? `${formatTrialDate(event.eventDate)} · ${event.status?.toLowerCase() ?? 'draft'}` : currentLabel ?? 'Choose a task'}</span></div></div>
      <button
        type="button"
        className="button-secondary event-workflow-toggle"
        aria-expanded={open}
        aria-controls="event-workflow-links"
        onClick={() => setOpenAt(open ? null : locationKey)}
      >
        Event tools{currentLabel ? `: ${currentLabel}` : ''}
      </button>
      <div id="event-workflow-links" className={`workflow-links event-workflow-links event-workflow-grid${open ? ' is-open' : ''}`}>
        {workflowGroups.map((group) => (
          <div key={group.label} className="event-workflow-group" role="group" aria-label={group.label}>
            <span className="event-workflow-group-label">{group.label}</span>
            {group.workflows.map((workflow) => (
              <Link
                key={workflow.id}
                to={`${basePath}${workflow.path}${workflow.search ?? ''}`}
                aria-current={current === workflow.id ? 'page' : undefined}
              >
                {workflow.label}
              </Link>
            ))}
            {group.label === 'Trial day' ? <Link to={`/check-in?eventId=${encodeURIComponent(eventId)}`}>Volunteer check-in</Link> : null}
          </div>
        ))}
      </div>
    </nav>
  );
}
