import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { CheckInResult } from '@netball-trials/types';
import type { ApiClient as Client } from '../api/client';
import { announceResult, resultLabel } from './feedback';
import { notifyCheckInUpdated } from './refresh';
import { checkInSessionEnded, SESSION_ENDED } from './session';

function announce(result: CheckInResult, contexts: Set<AudioContext>) {
  announceResult(result, {
    beep: (ok) => {
      let context: AudioContext | null = null;
      try {
        const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        context = new Ctx();
        contexts.add(context);
        const oscillator = context.createOscillator();
        oscillator.frequency.value = ok ? 880 : 440;
        oscillator.connect(context.destination);
        oscillator.onended = () => {
          contexts.delete(context!);
          void context?.close().catch(() => undefined);
        };
        oscillator.start();
        oscillator.stop(context.currentTime + 0.12);
      } catch {
        if (context) {
          contexts.delete(context);
          void context.close().catch(() => undefined);
        }
      }
    },
    vibrate: (pattern) => {
      try { navigator.vibrate?.(pattern); } catch { /* best effort */ }
    },
  });
}

export function ScanPage({ client }: { client: Client }) {
  const navigate = useNavigate();
  const [result, setResult] = useState<CheckInResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [undoable, setUndoable] = useState<{ id: string; name: string } | null>(null);
  const [canRescanLastToken, setCanRescanLastToken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [undoFailed, setUndoFailed] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const lastToken = useRef('');
  const busyRef = useRef(false);
  const sessionIsActive = useRef<(() => boolean) | null>(null);
  const deactivateSession = useRef<(() => void) | null>(null);
  const audioContexts = useRef(new Set<AudioContext>());

  const processToken = useCallback(async (token: string, isActive: () => boolean) => {
    if (busyRef.current || !isActive()) return;
    busyRef.current = true;
    setBusy(true);
    setUndoFailed(false);
    setError(null);
    setMessage(null);
    try {
      const scanned = await client.scan(token);
      if (!isActive()) return;
      setResult(scanned);
      setCanRescanLastToken(true);
      setUndoable(scanned.result === 'checked_in' && scanned.registrationId
        ? { id: scanned.registrationId, name: scanned.playerName ?? 'the last player' }
        : null);
      if (scanned.result === 'checked_in') notifyCheckInUpdated();
      announce(scanned, audioContexts.current);
    } catch (error) {
      if (!isActive()) return;
      if (checkInSessionEnded(error)) {
        deactivateSession.current?.();
        navigate('/check-in', SESSION_ENDED);
      } else {
        // A failed scan must not leave the previous player's green result on screen.
        setResult(null);
        setError('We couldn’t complete the scan. Check the connection, then retry this code or search by name.');
      }
    } finally {
      if (isActive()) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }, [client, navigate]);

  useEffect(() => {
    let stopped = false;
    let controls: { stop: () => void } | undefined;
    const isActive = () => !stopped;
    sessionIsActive.current = isActive;
    const deactivate = () => {
      if (stopped) return;
      stopped = true;
      sessionIsActive.current = null;
      busyRef.current = false;
      try { controls?.stop(); } catch { /* best effort */ }
      controls = undefined;
      for (const context of audioContexts.current) {
        if (context.state !== 'closed') void context.close().catch(() => undefined);
      }
      audioContexts.current.clear();
    };
    deactivateSession.current = deactivate;

    void (async () => {
      try {
        const { BrowserQRCodeReader } = await import('@zxing/browser');
        if (stopped) return;
        const reader = new BrowserQRCodeReader();
        const video = document.getElementById('scan-video') as HTMLVideoElement | null;
        if (!video) return;
        const started = await reader.decodeFromVideoDevice(undefined, video, (decoded) => {
          const token = decoded?.getText() ?? '';
          if (!token || stopped || busyRef.current || token === lastToken.current) return;
          lastToken.current = token;
          setCanRescanLastToken(false);
          void processToken(token, isActive);
        });
        if (stopped) {
          started.stop();
          return;
        }
        controls = started;
        setCameraReady(true);
      } catch {
        if (!stopped) setError('We can’t use the camera. Check your browser’s camera permission, or search by name.');
      }
    })();

    return () => {
      deactivate();
      if (deactivateSession.current === deactivate) deactivateSession.current = null;
    };
  }, [processToken]);

  function rearmLastToken() {
    if (!lastToken.current || busyRef.current) return;
    lastToken.current = '';
    setCanRescanLastToken(false);
    setMessage(null);
    setResult(null);
  }

  async function retryScan() {
    if (!lastToken.current || !sessionIsActive.current) return;
    await processToken(lastToken.current, sessionIsActive.current);
  }

  async function undo() {
    const isActive = sessionIsActive.current;
    if (!undoable || busyRef.current || !isActive?.()) return;
    // Block camera decodes until the undo settles.
    busyRef.current = true;
    setBusy(true);
    setUndoFailed(false);
    setError(null);
    setMessage(null);
    try {
      await client.undoCheckIn(undoable.id);
      if (!isActive()) return;
      setUndoable(null);
      setResult(null);
      setCanRescanLastToken(true);
      setMessage('Check-in undone. You can check the player in again.');
      notifyCheckInUpdated();
    } catch (error) {
      if (!isActive()) return;
      if (checkInSessionEnded(error)) {
        deactivateSession.current?.();
        navigate('/check-in', SESSION_ENDED);
      } else {
        setUndoFailed(true);
        setError('We couldn’t undo this check-in. Check the connection, then tap Undo again.');
      }
    } finally {
      if (isActive()) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }

  const label = result ? resultLabel(result) : null;

  return (
    <section className="scan-panel">
      <h1>Scan</h1>
      {busy ? <p className="scan-busy" aria-live="polite">Checking player…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {message ? <p role="status">{message}</p> : null}
      {!result && !message && !error && !busy ? (
        <p role="status" className="scan-instruction">
          {cameraReady
            ? "Camera ready. Hold the player's QR code steady in the frame."
            : 'Starting the camera. Allow access if prompted.'}
        </p>
      ) : null}
      <video id="scan-video" muted playsInline aria-label="Camera view for scanning player QR codes" />
      {label ? <p role="status" className="scan-result" data-tone={label.tone}>{label.text}</p> : null}
      {error && !undoFailed && lastToken.current ? <button type="button" disabled={busy} onClick={retryScan}>{busy ? 'Retrying…' : 'Retry scan'}</button> : null}
      {canRescanLastToken ? <button type="button" disabled={busy} onClick={rearmLastToken}>Scan same code again</button> : null}
      {undoable ? <button type="button" disabled={busy} onClick={undo}>{result ? 'Undo last check-in' : `Undo check-in for ${undoable.name}`}</button> : null}
      <p><Link to="/check-in/lookup">Find the player by name instead</Link></p>
    </section>
  );
}
