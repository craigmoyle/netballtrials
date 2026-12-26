import { useState } from 'react';
import { ApiError, type ApiClient, type PlannerExportType } from '../api/client';

export function useAuditedPrint(client: ApiClient, eventId: string, exportType: PlannerExportType) {
  const [printing, setPrinting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  async function print() {
    if (printing) return;
    setPrinting(true);
    setExportError(null);
    try {
      await client.recordExport(eventId, exportType);
      window.print();
    } catch (error) {
      setExportError(error instanceof ApiError && error.status === 410
        ? 'Printing has closed for this event under our data retention policy.'
        : error instanceof ApiError && (error.status === 401 || error.status === 403)
          ? 'We couldn’t confirm your Admin access. Sign in again before printing.'
          : 'We couldn’t record this print, so nothing was printed. Try again.');
    } finally {
      setPrinting(false);
    }
  }

  return { print, printing, exportError };
}
