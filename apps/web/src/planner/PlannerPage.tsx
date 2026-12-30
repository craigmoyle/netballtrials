import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { EventDTO, PlannerGapDTO, PlannerPreviewDTO, RoundPlanDTO, SelectorPositionOrder } from '@netball-trials/types';
import { ApiError, type ApiClient as Client } from '../api/client';
import { HelpTip } from '../admin/HelpTip';
import { lockedRoundsNote } from './locked-rounds';

type PlanAction = { ok: true; plan: RoundPlanDTO } | { ok: false; gaps: PlannerGapDTO[] };

export function PlannerPage({ client, eventId }: { client: Client; eventId: string }) {
  return <EventPlanner key={eventId} client={client} eventId={eventId} />;
}

function EventPlanner({ client, eventId }: { client: Client; eventId: string }) {
  const mounted = useRef(false);
  const [plan, setPlan] = useState<RoundPlanDTO | null>(null);
  const [publishedPlan, setPublishedPlan] = useState<RoundPlanDTO | null>(null);
  const [event, setEvent] = useState<EventDTO | null>(null);
  const [preview, setPreview] = useState<PlannerPreviewDTO | null>(null);
  const [gaps, setGaps] = useState<PlannerGapDTO[]>([]);
  const [fromRound, setFromRound] = useState(1);
  const [selectorPositionOrder, setSelectorPositionOrder] = useState<SelectorPositionOrder>('MIRRORED');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    Promise.all([
      client.getPlan(eventId),
      client.getEvent(eventId),
      client.getPlanPreview(eventId),
    ])
      .then(async ([loadedPlan, loadedEvent, loadedPreview]) => {
        const loadedPublishedPlan = loadedPlan?.status === 'PUBLISHED'
          ? loadedPlan
          : await client.getPublishedPlan(eventId);
        if (!active) return;
        setPlan(loadedPlan);
        setPublishedPlan(loadedPublishedPlan);
        setEvent(loadedEvent);
        setPreview(loadedPreview);
        setFromRound(Math.max(1, (loadedPublishedPlan?.frozenThroughRound ?? 0) + 1));
        setSelectorPositionOrder(loadedPlan?.selectorPositionOrder ?? loadedPublishedPlan?.selectorPositionOrder ?? 'MIRRORED');
      })
      .catch(() => { if (active) setLoadError("The planner details couldn't be loaded. Try again, or return to event settings."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [client, eventId, retry]);

  function applyAction(result: PlanAction) {
    setActionError(null);
    if (result.ok) {
      setPlan(result.plan);
      setGaps([]);
      if (result.plan.status === 'PUBLISHED') setPublishedPlan(result.plan);
    } else {
      setGaps(result.gaps);
    }
  }

  async function onGenerate() {
    setBusy(true);
    setActionError(null);
    setGaps([]);
    try {
      const result = await client.generatePlan(eventId, selectorPositionOrder);
      if (mounted.current) applyAction(result);
    } catch {
      if (mounted.current) setActionError("The draft couldn't be generated. Event settings and the last valid plan haven't changed.");
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function onPublish() {
    if (!plan || plan.status !== 'DRAFT' || busy) return;
    if (publishedPlan && !window.confirm(`Publish revision ${plan.revision}? It replaces the live schedule, revision ${publishedPlan.revision}.${lockedRoundsNote(publishedPlan.frozenThroughRound, plan.frozenThroughRound)}`)) return;
    setBusy(true);
    setActionError(null);
    setGaps([]);
    try {
      const result = await client.publishPlan(eventId, plan.id);
      if (!mounted.current) return;
      applyAction(result);
      // The API only publishes a plan that matches who is playing.
      if (result.ok) setPreview((current) => current && { ...current, rosterChanged: false });
    } catch (error) {
      if (!mounted.current) return;
      setActionError(error instanceof ApiError && error.status === 409
        ? 'Another Admin published a newer revision. Reload and review it before publishing.'
        : "This revision couldn't be published. The last published plan hasn't changed.");
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function onCompleteRound() {
    if (!publishedPlan || publishedPlan.frozenThroughRound >= publishedPlan.rounds || busy) return;
    const round = publishedPlan.frozenThroughRound + 1;
    if (!window.confirm(`Complete round ${round} and freeze it? Frozen rounds can't be edited.`)) return;
    setBusy(true);
    setActionError(null);
    setGaps([]);
    try {
      const result = await client.completePlanRound(eventId, round, publishedPlan.id);
      if (!mounted.current) return;
      if (!result.ok) {
        setActionError(result.gaps.map((gap) => gap.message).join(' ') || "This round couldn't be completed. The published plan hasn't changed.");
        return;
      }
      applyAction(result);
      setFromRound(Math.min(result.plan.rounds, result.plan.frozenThroughRound + 1));
    } catch (error) {
      if (mounted.current) setActionError(error instanceof ApiError && error.status === 409
        ? 'Another Admin changed the plan. Reload before completing this round.'
        : "This round couldn't be completed. The published plan hasn't changed.");
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function onReconcile() {
    if (!publishedPlan || busy) return;
    setBusy(true);
    setActionError(null);
    setGaps([]);
    try {
      const result = await client.reconcilePlan(eventId);
      if (mounted.current) applyAction(result);
    } catch {
      if (mounted.current) setActionError("The plan couldn't be updated for roster changes. Saved attendance and the published plan haven't changed.");
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function onRegenerate() {
    if (!publishedPlan || busy) return;
    setBusy(true);
    setActionError(null);
    setGaps([]);
    try {
      const result = await client.regeneratePlan(eventId, fromRound, publishedPlan.id, undefined, selectorPositionOrder);
      if (mounted.current) applyAction(result);
    } catch (error) {
      if (!mounted.current) return;
      setActionError(error instanceof ApiError && error.status === 409
        ? 'Another Admin published a newer revision. Reload and review it before regenerating.'
        : "The rounds from this point couldn't be regenerated. The published plan hasn't changed.");
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  if (loading) return <p role="status">Loading planner settings...</p>;
  if (loadError || !event || !preview) {
    return <section><h1>Round planner</h1><p role="alert">{loadError ?? 'Planning settings are unavailable.'}</p><button type="button" onClick={() => setRetry((count) => count + 1)}>Retry</button></section>;
  }

  const canRegenerate = Boolean(publishedPlan && publishedPlan.frozenThroughRound < publishedPlan.rounds);

  return (
    <section className="planner-page">
      <div className="admin-page-title-row"><h1>Round planner</h1><HelpTip label="Drafts and publishing">Generate a draft to review it. The live schedule changes only when you publish that revision.</HelpTip></div>
      <p>{event.name} · {event.division} {event.section}</p>
      <p>
        {event.courts} courts · {event.playMinutes}-minute games · {event.changeoverMinutes}-minute changeover · minimum games per position choice {event.rank1Min}/{event.rank2Min}/{event.rank3Min} · playing window {event.gameStartTime}–{event.endTime}. <Link to={`/admin/events/${eventId}`}>Adjust event settings</Link>
      </p>
      <p>
        {preview.checkedInPlayers} checked-in players. Minimum rounds: {preview.minimumRounds}. These would take {preview.requiredMinutes} of the {preview.windowMinutes} minutes available. This is an estimate; the planner may need more rounds to meet every court, position and fairness rule.
      </p>
      {!preview.fitsTimeWindow ? <p role="alert">The minimum number of rounds won't fit in the playing window. Adjust the settings before generating.</p> : null}

      <section aria-labelledby="planner-status-heading" className="planner-status">
        <h2 id="planner-status-heading">Current plan</h2>
        {publishedPlan ? (
          <p>{plan?.id === publishedPlan.id ? 'Published' : 'Active published'} revision {publishedPlan.revision} · {publishedPlan.rounds} rounds</p>
        ) : <p>No published revision yet.</p>}
        {plan && plan.id !== publishedPlan?.id ? <p>Draft revision {plan.revision} · {plan.rounds} rounds</p> : !plan ? <p>No draft yet.</p> : null}
        {publishedPlan ? <p><Link to={`/admin/events/${eventId}/games`}>View the Full Game List</Link> · <Link to={`/admin/events/${eventId}/sheets`}>Print selector sheets</Link></p> : null}
      </section>

      {gaps.length > 0 ? <div role="alert"><h2>Plan needs attention</h2><ul>{gaps.map((gap) => <li key={`${gap.code}-${gap.message}`}>{gap.message}</li>)}</ul><p>Adjust the event settings or checked-in roster, then generate a new draft.</p></div> : null}
      {actionError ? <p role="alert">{actionError}</p> : null}

      <section aria-labelledby="planner-draft-heading">
        <h2 id="planner-draft-heading">Generate and publish</h2>
        <fieldset className="selector-position-order">
          <legend>Selector sheet position order</legend>
          <label><input type="radio" name="selector-position-order" value="MIRRORED" checked={selectorPositionOrder === 'MIRRORED'} disabled={busy} onChange={() => setSelectorPositionOrder('MIRRORED')} /> Team A GS–GK, Team B GK–GS (default)</label>
          <label><input type="radio" name="selector-position-order" value="REVERSED" checked={selectorPositionOrder === 'REVERSED'} disabled={busy} onChange={() => setSelectorPositionOrder('REVERSED')} /> Team A GK–GS, Team B GS–GK</label>
          <label><input type="radio" name="selector-position-order" value="SAME" checked={selectorPositionOrder === 'SAME'} disabled={busy} onChange={() => setSelectorPositionOrder('SAME')} /> Both teams GS–GK</label>
        </fieldset>
        <p className="button-row">
          <button type="button" onClick={onGenerate} disabled={busy}>{busy ? 'Working...' : 'Generate draft'}</button>
          {plan?.status === 'DRAFT' ? <button type="button" onClick={onPublish} disabled={busy}>{busy ? 'Working...' : 'Publish revision'}</button> : null}
        </p>
        {plan?.status === 'DRAFT' && plan.slots.length > 0 ? (
          <details open className="planner-draft-preview">
            <summary>Draft schedule preview ({plan.rounds} rounds)</summary>
            <div className="table-scroll" role="region" aria-label="Schedule preview" tabIndex={0}>
              <table className="schedule-preview">
                <caption>Schedule preview — {plan.status.toLowerCase()} revision {plan.revision}</caption>
                <thead><tr><th scope="col">Round</th><th scope="col">Court</th><th scope="col">Team</th><th scope="col">Position</th><th scope="col">Number</th><th scope="col">Player</th></tr></thead>
                <tbody>
                  {plan.slots.map((slot) => <tr key={slot.id}><td>{slot.round}</td><td>{slot.court}</td><td>{slot.team === 0 ? 'A' : 'B'}</td><td>{slot.position}</td><td>{slot.bibNumber ?? '—'}</td><td>{slot.playerName}</td></tr>)}
                </tbody>
              </table>
            </div>
          </details>
        ) : plan?.status === 'DRAFT' ? <p>No player assignments in this draft.</p> : null}
      </section>

      {publishedPlan ? (
        <section aria-labelledby="planner-live-heading">
          <h2 id="planner-live-heading">During the trial</h2>
          {canRegenerate && preview.rosterChanged ? <p role="note" className="planner-roster-changed"><strong>Who is playing has changed since this plan went live.</strong> Complete any round that has been played, then update the plan.</p> : null}
          {publishedPlan.frozenThroughRound < publishedPlan.rounds ? (
            <p><button type="button" onClick={onCompleteRound} disabled={busy}>{busy ? 'Working...' : `Complete round ${publishedPlan.frozenThroughRound + 1}`}</button></p>
          ) : <p>All rounds are complete.</p>}
          {canRegenerate ? (
            <>
              <p><button type="button" className="button-secondary" onClick={onReconcile} disabled={busy}>{busy ? 'Working...' : 'Update plan for roster changes'}</button></p>
              <p>
                <label htmlFor="fromRound">Regenerate from round</label>
                <input id="fromRound" type="number" min={Math.max(1, publishedPlan.frozenThroughRound + 1)} max={publishedPlan.rounds} value={fromRound} onChange={(eventChange) => setFromRound(Number(eventChange.target.value))} />
                <button type="button" onClick={onRegenerate} disabled={busy || fromRound < Math.max(1, publishedPlan.frozenThroughRound + 1) || fromRound > publishedPlan.rounds}>{busy ? 'Working...' : 'Regenerate future rounds'}</button>
              </p>
            </>
          ) : <p>All rounds in the published revision are frozen. There are no later rounds to regenerate.</p>}
        </section>
      ) : null}
    </section>
  );
}
