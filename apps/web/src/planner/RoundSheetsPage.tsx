import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { EventDTO, RoundPlanDTO } from '@netball-trials/types';
import type { ApiClient as Client } from '../api/client';
import { HelpTip } from '../admin/HelpTip';
import { playsInRound, POSITIONS } from '@netball-trials/types';
import { useAuditedPrint } from './useAuditedPrint';

type Orientation = 'portrait' | 'landscape';

export function RoundSheetsPage({ client, eventId }: { client: Client; eventId: string }) {
  const { print, printing, exportError } = useAuditedPrint(client, eventId, 'round_handouts_print');
  const [event, setEvent] = useState<EventDTO | null>(null);
  const [plan, setPlan] = useState<RoundPlanDTO | null>(null);
  const [orientation, setOrientation] = useState<Orientation>('landscape');
  const [selectedRound, setSelectedRound] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([client.getEvent(eventId), client.getPublishedPlan(eventId)])
      .then(([loadedEvent, loadedPlan]) => {
        if (!active) return;
        setEvent(loadedEvent);
        setPlan(loadedPlan?.status === 'PUBLISHED' ? loadedPlan : null);
        setSelectedRound(1);
      })
      .catch(() => { if (active) setError("The event and published rounds couldn't be loaded. Try again."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [client, eventId, retry]);

  const playerById = new Map((plan?.players ?? []).map((player) => [player.registrationId, player]));
  const slotByKey = new Map((plan?.slots ?? []).map((slot) => [`${slot.round}:${slot.court}:${slot.position}:${slot.team}`, slot]));

  return (
    <section className="round-sheets-page">
      <header className="round-sheets-controls no-print">
        <h1>Round handouts</h1>
        <p>Print one sheet per round so players can find their court, position and team.</p>
        {plan ? (
          <>
            <div className="round-sheet-help">Each sheet shows one round. <HelpTip label="Page orientation">Landscape fits three courts across and portrait fits two. Either way, all courts for a round stay on one sheet.</HelpTip></div>
            <nav className="sheet-page-controls" aria-label="Round handout pages"><button type="button" className="button-secondary" disabled={selectedRound === 1} onClick={() => setSelectedRound((round) => Math.max(1, round - 1))}>Previous round</button><span>Round {selectedRound} of {plan.rounds}</span><button type="button" className="button-secondary" disabled={selectedRound === plan.rounds} onClick={() => setSelectedRound((round) => Math.min(plan.rounds, round + 1))}>Next round</button></nav>
            <fieldset className="round-sheet-orientation">
              <legend>Page orientation</legend>
              {(['landscape', 'portrait'] as const).map((value) => (
                <label key={value}>
                  <input type="radio" name="round-sheet-orientation" value={value} checked={orientation === value} onChange={() => setOrientation(value)} />
                  {value === 'landscape' ? 'Landscape' : 'Portrait'}
                </label>
              ))}
            </fieldset>
            <button type="button" disabled={printing} onClick={print}>{printing ? 'Preparing print…' : 'Print round handouts'}</button>
            {exportError ? <p role="alert">{exportError}</p> : null}
          </>
        ) : null}
        <nav aria-label="Round handout links">
          <Link to={`/admin/events/${eventId}/games`}>Full Game List</Link>{' '}
          <Link to={`/admin/events/${eventId}/plan`}>Plan rounds</Link>
        </nav>
      </header>

      {loading ? <p role="status">Loading published rounds...</p> : null}
      {!loading && error ? <div role="alert"><p>{error}</p><button type="button" onClick={() => setRetry((count) => count + 1)}>Retry</button></div> : null}
      {!loading && !error && !plan ? (
        <div className="round-sheet-empty">
          <p role="status">Publish the round plan before printing handouts.</p>
          <Link to={`/admin/events/${eventId}/plan`}>Open Plan rounds</Link>
        </div>
      ) : null}
      {!loading && !error && plan ? (
        <div className={`round-sheet-preview round-sheet-preview--${orientation}`} data-orientation={orientation} data-courts={plan.courts} role="region" aria-label="Round handout preview" tabIndex={0}>
          <style>{`@media print { @page { size: A4 ${orientation}; margin: 8mm; } }`}</style>
          {Array.from({ length: plan.rounds }, (_, index) => {
            const round = index + 1;
            const playingIds = new Set(plan.slots.filter((slot) => slot.round === round).map((slot) => slot.registrationId));
            const notPlaying = plan.players.filter((player) => playsInRound(player, round) && !playingIds.has(player.registrationId));
            return (
              <article className={`round-print-sheet${round === selectedRound ? ' is-current' : ''}`} aria-labelledby={`round-sheet-title-${round}`} key={round}>
                <header className="round-print-heading">
                  <h2 id={`round-sheet-title-${round}`}>{event?.name ?? plan.eventName} — Round {round}</h2>
                  <p>{event?.eventDate ? new Date(event.eventDate).toLocaleDateString('en-AU', { timeZone: 'Australia/Melbourne', dateStyle: 'long' }) : ''}{event?.venue ? ` · ${event.venue}` : ''}{event?.gameStartTime ? ` · Games start ${event.gameStartTime}` : ''}</p>
                </header>
                <div className="round-print-courts">
                  {Array.from({ length: plan.courts }, (_, courtIndex) => {
                    const court = courtIndex + 1;
                    return (
                      <section className="round-print-court" aria-labelledby={`round-${round}-court-${court}`} key={court}>
                        <h3 id={`round-${round}-court-${court}`}>Court {court}</h3>
                        <table aria-label={`Round ${round}, Court ${court}`}>
                          <thead><tr><th scope="col">Position</th><th scope="col">Team A</th><th scope="col">Team B</th></tr></thead>
                          <tbody>{POSITIONS.map((position) => (
                            <tr key={position}>
                              <th scope="row">{position}</th>
                              {[0, 1].map((team) => {
                                const slot = slotByKey.get(`${round}:${court}:${position}:${team}`);
                                const player = slot?.registrationId ? playerById.get(slot.registrationId) : undefined;
                                const name = slot?.playerName ?? player?.playerName;
                                const number = slot?.bibNumber ?? player?.bibNumber;
                                return <td key={team}>{name ? <span className="round-sheet-player">{name}<small>Number {number ?? '—'}</small></span> : 'Unfilled'}</td>;
                              })}
                            </tr>
                          ))}</tbody>
                        </table>
                      </section>
                    );
                  })}
                </div>
                <section className="round-print-not-playing" aria-labelledby={`round-${round}-not-playing`}>
                  <h3 id={`round-${round}-not-playing`}>Not playing this round</h3>
                  {notPlaying.length ? <ul>{notPlaying.map((player) => <li key={player.registrationId}>{player.playerName} <span>Number {player.bibNumber ?? '—'}</span></li>)}</ul> : <p>Everyone is playing this round.</p>}
                </section>
              </article>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
