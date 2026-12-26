import type { CheckInResult } from '@netball-trials/types';

export function resultLabel(result: CheckInResult): { tone: 'ok' | 'warn' | 'error'; text: string } {
  const player = result.playerName
    ? `${result.playerName}${result.bibNumber !== undefined ? `, Number ${result.bibNumber}` : ''}`
    : result.bibNumber !== undefined ? `Number ${result.bibNumber}` : 'Player';
  if (result.result === 'checked_in') {
    return { tone: result.referToCommittee ? 'warn' : 'ok', text: `${player}${result.referToCommittee ? ' — Refer to committee' : ''}` };
  }
  if (result.result === 'already') {
    return { tone: 'warn', text: `${player} (already checked in)${result.referToCommittee ? ' — Refer to committee' : ''}` };
  }
  if (result.referToCommittee) return { tone: 'warn', text: `${player} — Refer to committee` };
  if (result.reason === 'not_paid') {
    return { tone: 'error', text: 'Payment not confirmed. Refer to the desk.' };
  }
  return { tone: 'error', text: 'We couldn’t read this code. Search for the player by name.' };
}

export function announceResult(
  result: CheckInResult,
  deps: { beep: (ok: boolean) => void; vibrate: (pattern: number[]) => void },
): void {
  const { tone } = resultLabel(result);
  deps.beep(tone === 'ok');
  deps.vibrate(tone === 'ok' ? [40] : [40, 60, 40]);
}
