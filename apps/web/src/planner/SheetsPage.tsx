import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, type ApiClient as Client } from '../api/client';
import { useAuditedPrint } from './useAuditedPrint';

export function SheetsPage({ client, eventId }: { client: Client; eventId: string }) {
  const { print, printing, exportError } = useAuditedPrint(client, eventId, 'selector_sheets_print');
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const previewRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    setHtml(null);
    setError(null);
    void (async () => {
      try {
        const plan = await client.getPublishedPlan(eventId);
        if (!active) return;
        if (!plan || plan.status !== 'PUBLISHED') {
          setError('Publish a plan before printing selector sheets.');
          return;
        }
        const loaded = await client.getSheetsHtml(eventId);
        if (active) setHtml(loaded);
      } catch (reason) {
        if (!active) return;
        if (reason instanceof ApiError && reason.status === 409 && reason.message === 'court_colors_unassigned') {
          setError('Team A and Team B colours must be set for every court in Event operations before printing selector sheets.');
        } else setError("The selector sheets couldn't be loaded. Try again.");
      }
    })();
    return () => { active = false; };
  }, [client, eventId, retry]);

  useEffect(() => {
    const sheets = Array.from(previewRef.current?.querySelectorAll<HTMLElement>('.sheet') ?? []);
    setPageCount(Math.max(1, sheets.length));
    setPage(1);
  }, [html]);

  useEffect(() => {
    const sheets = Array.from(previewRef.current?.querySelectorAll<HTMLElement>('.sheet') ?? []);
    sheets.forEach((sheet, index) => sheet.toggleAttribute('data-current-sheet', index + 1 === page));
  }, [html, page]);

  if (error) {
    return (
      <section className="no-print">
        <h1>Selector sheets</h1>
        <p role="alert">{error}</p>
        {error.includes('Publish a plan')
          ? <Link to={`/admin/events/${eventId}/plan`}>Review the round plan</Link>
          : error.startsWith('Team A and Team B colours')
            ? <Link to={`/admin/events/${eventId}/operations`}>Event operations and court colours</Link>
            : <button type="button" onClick={() => setRetry((count) => count + 1)}>Retry</button>}
        {' '}<Link to={`/admin/events/${eventId}/sheets/blank`}>Open blank sheet</Link>
      </section>
    );
  }
  if (html === null) return <p role="status">Loading published selector sheets...</p>;

  return (
    <div className="sheets-page">
      <header className="no-print">
        <h1>Selector sheets</h1>
        <Link to={`/admin/events/${eventId}/plan`}>Back to round plan</Link>{' '}
        <Link to={`/admin/events/${eventId}/sheets/blank`}>Open blank sheet</Link>{' '}
        <button type="button" disabled={printing} onClick={print}>{printing ? 'Preparing print…' : 'Print selector sheets'}</button>
        {exportError ? <p role="alert">{exportError}</p> : null}
        <nav className="sheet-page-controls" aria-label="Selector sheet pages"><button type="button" className="button-secondary" disabled={page === 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>Previous sheet</button><span>Sheet {page} of {pageCount}</span><button type="button" className="button-secondary" disabled={page === pageCount} onClick={() => setPage((current) => Math.min(pageCount, current + 1))}>Next sheet</button></nav>
      </header>
      <div ref={previewRef} className="sheet-preview sheet-preview--paged" role="region" aria-label="Selector sheet preview" tabIndex={0} dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}
