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
        ? 'The print period has ended under the data-retention policy.'
        : error instanceof ApiError && (error.status === 401 || error.status === 403)
          ? 'Your Admin access could not be confirmed. Sign in again before printing.'
          : 'Could not record this export. Nothing was printed. Try again.');
    } finally {
      setPrinting(false);
    }
  }

  return { print, printing, exportError };
}
