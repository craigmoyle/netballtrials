import { Fragment, useState } from 'react';
import type { EventCourtColorDTO, EventDTO, RoundPlanDTO, RoundPlanPlayerDTO, RoundSlotDTO } from '@netball-trials/types';
import { HelpTip } from '../admin/HelpTip';
import type { measureOpponentVariety } from './opponent-variety';
import type { ApiClient } from '../api/client';
import { useAuditedPrint } from './useAuditedPrint';

type DisplayPlayer = { playerName: string; bibNumber: number | null };
type OpponentStats = ReturnType<typeof measureOpponentVariety>;
type CommonProps = {
  plan: RoundPlanDTO;
  reportPlayers: RoundPlanPlayerDTO[];
  assignmentsByPlayer: Map<string, RoundSlotDTO[]>;
};

export function PlayerStatisticsReport({ plan, reportPlayers, assignmentsByPlayer, opponentStats, playerDetails }: CommonProps & {
  opponentStats: OpponentStats;
  playerDetails: (registrationId: string) => DisplayPlayer;
}) {
  const [sort, setSort] = useState({ key: 'player', direction: 'asc' as 'asc' | 'desc' });
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'repeat' | 'other' | 'unplayed'>('all');
  const [page, setPage] = useState(1);
  const courtNumbers = Array.from({ length: plan.courts }, (_, index) => index + 1);
  const repeatedPairings = opponentStats.repeatedPairings
    .map((pair) => ({ ...pair, playerA: playerDetails(pair.playerAId), playerB: playerDetails(pair.playerBId) }))
    .sort((a, b) => b.meetings - a.meetings || a.playerA.playerName.localeCompare(b.playerA.playerName) || a.playerB.playerName.localeCompare(b.playerB.playerName));
  const rows = reportPlayers.map((player) => {
    const slots = assignmentsByPlayer.get(player.registrationId) ?? [];
    const counts = { rank1: 0, rank2: 0, rank3: 0, other: 0 };
    for (const slot of slots) {
      if (slot.position === player.rank1Position) counts.rank1 += 1;
      else if (player.rank2Position && slot.position === player.rank2Position) counts.rank2 += 1;
      else if (player.rank3Position && slot.position === player.rank3Position) counts.rank3 += 1;
      else counts.other += 1;
    }
    const courtCounts = new Map<number, number>();
    for (const slot of slots) courtCounts.set(slot.court, (courtCounts.get(slot.court) ?? 0) + 1);
    return {
      player,
      slots,
      counts,
      courtCounts,
      variety: opponentStats.byPlayer.get(player.registrationId) ?? { uniqueOpponents: 0, repeatMeetings: 0 },
      chosenPositions: [player.rank1Position, player.rank2Position, player.rank3Position].filter(Boolean).join(', '),
    };
  });
  const valueFor = (row: typeof rows[number], key: string): string | number => key === 'player' ? row.player.playerName
    : key === 'number' ? row.player.bibNumber ?? Number.MAX_SAFE_INTEGER
    : key === 'games' ? row.slots.length
    : key === 'position1' ? row.counts.rank1
    : key === 'position2' ? row.counts.rank2
    : key === 'position3' ? row.counts.rank3
    : key === 'other' ? row.counts.other
    : key === 'unique' ? row.variety.uniqueOpponents
    : key === 'repeat' ? row.variety.repeatMeetings
    : row.courtCounts.get(Number(key.replace('court', ''))) ?? 0;
  const sortedRows = [...rows].sort((a, b) => {
    const left = valueFor(a, sort.key);
    const right = valueFor(b, sort.key);
    const compared = typeof left === 'number' && typeof right === 'number' ? left - right : String(left).localeCompare(String(right));
    return sort.direction === 'asc' ? compared : -compared;
  });
  const query = search.trim().toLocaleLowerCase();
  const filteredRows = sortedRows.filter((row) => {
    if (query && !`${row.player.playerName} ${row.player.bibNumber ?? ''}`.toLocaleLowerCase().includes(query)) return false;
    if (filter === 'repeat') return row.variety.repeatMeetings > 0;
    if (filter === 'other') return row.counts.other > 0;
    if (filter === 'unplayed') return row.slots.length === 0;
    return true;
  });
  const pageSize = 20;
  const pageCount = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const visibleRows = filteredRows.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const sortBy = (key: string) => {
    setSort((current) => ({ key, direction: current.key === key && current.direction === 'asc' ? 'desc' : 'asc' }));
    setPage(1);
  };
  const sortableHeader = (key: string, label: string) => <th scope="col" aria-sort={sort.key === key ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}><button type="button" className="sort-button" onClick={() => sortBy(key)}>{label}</button></th>;

  return <section className="player-report" aria-labelledby="player-statistics-heading">
    <div className="admin-page-title-row"><h2 id="player-statistics-heading">Player Statistics</h2><HelpTip label="Direct opponent meetings">The direct opponent is the corresponding opposing position: GS–GK, GA–GD, WA–WD or C–C. Other opposing-team players do not count.</HelpTip></div>
    <p>Other counts games outside a player's selected positions. Direct opponents are GS–GK, GA–GD, WA–WD or C–C. Unique opponent games counts games against opponents faced once. Repeat-opponent games counts games against opponents faced more than once. Together they equal Games.</p>
    <dl className="report-summary-strip" aria-label="Player statistics summary">
      <div><dt>Players</dt><dd>{rows.length}</dd></div>
      <div><dt>Player-games</dt><dd>{rows.reduce((total, row) => total + row.slots.length, 0)}</dd></div>
      <div><dt>Repeat pairings</dt><dd>{opponentStats.repeatedPairs}</dd></div>
      <div><dt>Not scheduled</dt><dd>{rows.filter((row) => row.slots.length === 0).length}</dd></div>
    </dl>
    <div className="report-toolbar" role="group" aria-label="Player statistics filters">
      <label htmlFor="player-statistics-search">Find player or Number<input id="player-statistics-search" type="search" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Player name or Number" /></label>
      <label htmlFor="player-statistics-filter">Show<select id="player-statistics-filter" value={filter} onChange={(event) => { setFilter(event.target.value as typeof filter); setPage(1); }}><option value="all">All players</option><option value="repeat">Repeat opponents</option><option value="other">Other positions</option><option value="unplayed">Not scheduled</option></select></label>
      <a className="report-jump-link" href="#repeat-opponent-heading">View repeated opponent pairings</a>
    </div>
    <p className="report-result-count" role="status">Showing {visibleRows.length} of {filteredRows.length} matching players.</p>
    <p className="player-report-scroll-note">Scroll horizontally to view all columns.</p>
    <div className="table-scroll" role="region" aria-label="Scrollable player statistics" tabIndex={0}>
      <table className="player-statistics-table">
        <caption>Player Statistics</caption>
        <thead><tr>{sortableHeader('player', 'Player')}{sortableHeader('number', 'Number')}{sortableHeader('games', 'Games')}{sortableHeader('position1', 'Position 1')}{sortableHeader('position2', 'Position 2')}{sortableHeader('position3', 'Position 3')}{sortableHeader('other', 'Other')}{sortableHeader('unique', 'Unique opponent games')}{sortableHeader('repeat', 'Repeat-opponent games')}{courtNumbers.map((court) => <Fragment key={court}>{sortableHeader(`court${court}`, `Court ${court}`)}</Fragment>)}</tr></thead>
        <tbody>{visibleRows.map(({ player, slots, counts, courtCounts, variety, chosenPositions }) => <tr key={player.registrationId}><th scope="row">{player.playerName} <span className="player-chosen-positions">({chosenPositions})</span></th><td data-label="Number" aria-label={`Number: ${player.bibNumber ?? '—'}`}>{player.bibNumber ?? '—'}</td><td data-label="Games" aria-label={`Games: ${slots.length}`}>{slots.length}</td><td data-label="Position 1" aria-label={`Position 1: ${counts.rank1}`}>{counts.rank1}</td><td data-label="Position 2" aria-label={`Position 2: ${counts.rank2}`}>{counts.rank2}</td><td data-label="Position 3" aria-label={`Position 3: ${counts.rank3}`}>{counts.rank3}</td><td data-label="Other" aria-label={`Other: ${counts.other}`}>{counts.other}</td><td data-label="Unique opponent games" aria-label={`Unique opponent games: ${variety.uniqueOpponents}`}>{variety.uniqueOpponents}</td><td data-label="Repeat-opponent games" aria-label={`Repeat-opponent games: ${variety.repeatMeetings}`}>{variety.repeatMeetings}</td>{courtNumbers.map((court) => <td data-label={`Court ${court}`} aria-label={`Court ${court}: ${courtCounts.get(court) ?? 0}`} key={court}>{courtCounts.get(court) ?? 0}</td>)}</tr>)}</tbody>
      </table>
    </div>
    {pageCount > 1 ? <nav className="report-pagination" aria-label="Player statistics pages"><button type="button" className="button-secondary" disabled={currentPage === 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>Previous players</button><span>Page {currentPage} of {pageCount}</span><button type="button" className="button-secondary" disabled={currentPage === pageCount} onClick={() => setPage((value) => Math.min(pageCount, value + 1))}>Next players</button></nav> : null}
    <details className="repeat-opponent-report">
      <summary id="repeat-opponent-heading">Repeated opponent pairings ({opponentStats.repeatedPairs})</summary>
      <p>Each row is a two-way direct-position pairing. Both players share the Meetings count, and every meeting adds to both players' Repeat-opponent games.</p>
      {repeatedPairings.length > 0 ? <div className="table-scroll" role="region" aria-label="Scrollable repeated opponent pairings" tabIndex={0}>
        <table className="repeat-opponent-table"><caption>Repeated opponent pairings</caption><thead><tr><th scope="col">Meetings</th><th scope="col">Player 1</th><th scope="col">Player 1 Number</th><th scope="col">Player 2</th><th scope="col">Player 2 Number</th></tr></thead><tbody>{repeatedPairings.map((pair) => <tr key={`${pair.playerAId}:${pair.playerBId}`}><th scope="row" data-label="Meetings" aria-label={`Meetings: ${pair.meetings}`}>{pair.meetings}</th><td data-label="Player 1" aria-label={`Player 1: ${pair.playerA.playerName}`}>{pair.playerA.playerName}</td><td data-label="Player 1 Number" aria-label={`Player 1 Number: ${pair.playerA.bibNumber ?? '—'}`}>{pair.playerA.bibNumber ?? '—'}</td><td data-label="Player 2" aria-label={`Player 2: ${pair.playerB.playerName}`}>{pair.playerB.playerName}</td><td data-label="Player 2 Number" aria-label={`Player 2 Number: ${pair.playerB.bibNumber ?? '—'}`}>{pair.playerB.bibNumber ?? '—'}</td></tr>)}</tbody></table>
      </div> : <p>No repeat opponent pairings in this plan.</p>}
    </details>
  </section>;
}

function colorFor(colors: EventCourtColorDTO[], court: number, team: 0 | 1) {
  const pair = colors.find((item) => item.court === court);
  return team === 0 ? pair?.teamAColor ?? null : pair?.teamBColor ?? null;
}

export function PlayerReferenceReport({ client, plan, reportPlayers, assignmentsByPlayer, event, courtColors }: CommonProps & {
  client: ApiClient;
  event: EventDTO | null;
  courtColors: EventCourtColorDTO[];
}) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const query = search.trim().toLocaleLowerCase();
  const filteredPlayers = reportPlayers.filter((player) => !query || `${player.playerName} ${player.bibNumber ?? ''}`.toLocaleLowerCase().includes(query));
  const pageSize = 20;
  const pageCount = Math.max(1, Math.ceil(filteredPlayers.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const visiblePlayers = filteredPlayers.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const { print, printing, exportError } = useAuditedPrint(client, plan.eventId, 'player_reference_print');
  return <section className="player-report player-reference-report" aria-labelledby="player-reference-heading">
    <div className="admin-page-title-row"><h2 id="player-reference-heading">Player Reference</h2><button type="button" className="no-print button-secondary" disabled={printing} onClick={print}>{printing ? 'Preparing print…' : 'Print player reference / PDF'}</button></div>
    {exportError ? <p className="no-print" role="alert">{exportError}</p> : null}
    <p className="player-reference-print-context no-screen">{event?.name} · {event?.division} {event?.section} · Revision {plan.revision}</p>
    <dl className="report-summary-strip no-print" aria-label="Player reference summary"><div><dt>Players shown</dt><dd>{filteredPlayers.length}</dd></div><div><dt>Rounds</dt><dd>{plan.rounds}</dd></div><div><dt>Frozen rounds</dt><dd>{plan.frozenThroughRound}</dd></div><div><dt>Revision</dt><dd>{plan.revision}</dd></div></dl>
    <div className="report-toolbar no-print"><label htmlFor="player-reference-search">Find player or Number<input id="player-reference-search" type="search" value={search} onChange={(eventChange) => { setSearch(eventChange.target.value); setPage(1); }} placeholder="Player name or Number" /></label><p className="report-result-count" role="status">Showing {visiblePlayers.length} of {filteredPlayers.length} players.</p></div>
    <p className="player-report-scroll-note">Scroll horizontally to view all rounds.</p>
    <div className="table-scroll" role="region" aria-label="Scrollable player reference" tabIndex={0}>
      <table className="player-reference-table"><caption>Player Reference</caption><thead><tr><th scope="col">Player</th><th scope="col">Number</th>{Array.from({ length: plan.rounds }, (_, index) => <th scope="col" key={index + 1}>Round {index + 1}</th>)}</tr></thead><tbody>{filteredPlayers.map((player, index) => <tr className={`report-page-row${Math.floor(index / pageSize) + 1 === currentPage ? ' is-current' : ''}`} key={player.registrationId}>
        <th scope="row">{player.playerName}</th><td>{player.bibNumber ?? '—'}</td>
        {Array.from({ length: plan.rounds }, (_, roundIndex) => {
          const slot = assignmentsByPlayer.get(player.registrationId)?.find((assignment) => assignment.round === roundIndex + 1);
          if (!slot) return <td key={roundIndex + 1}>Not playing</td>;
          const color = colorFor(courtColors, slot.court, slot.team === 0 ? 0 : 1);
          return <td key={roundIndex + 1}>Court {slot.court}, {slot.position}, {slot.team === 0 ? 'Team A' : 'Team B'} — {color?.name ?? 'Colour not set'}</td>;
        })}
      </tr>)}</tbody></table>
    </div>
    {pageCount > 1 ? <nav className="report-pagination no-print" aria-label="Player reference pages"><button type="button" className="button-secondary" disabled={currentPage === 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>Previous players</button><span>Page {currentPage} of {pageCount}</span><button type="button" className="button-secondary" disabled={currentPage === pageCount} onClick={() => setPage((value) => Math.min(pageCount, value + 1))}>Next players</button></nav> : null}
  </section>;
}
