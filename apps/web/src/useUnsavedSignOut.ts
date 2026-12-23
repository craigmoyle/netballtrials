import { useEffect, useRef } from 'react';
import { useBlocker } from 'react-router-dom';

export const CONFIRM_UNSAVED_SIGN_OUT = 'confirm-unsaved-navigation';

export function useUnsavedSignOut(dirty: boolean, message: string) {
  const current = useRef({ dirty, message });
  current.current = { dirty, message };
  useEffect(() => {
    const confirmSignOut = (event: Event) => {
      if (!event.defaultPrevented && current.current.dirty && !window.confirm(current.current.message)) event.preventDefault();
    };
    document.addEventListener(CONFIRM_UNSAVED_SIGN_OUT, confirmSignOut);
    return () => document.removeEventListener(CONFIRM_UNSAVED_SIGN_OUT, confirmSignOut);
  }, []);
}

/** Ask before text that only lives in this page is lost: navigating, sign-out or closing the tab. */
export function useUnsavedWarning(dirty: boolean, message: string) {
  useUnsavedSignOut(dirty, message);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
  const asked = useRef(false);
  useEffect(() => {
    if (blocker.state !== 'blocked') { asked.current = false; return; }
    if (asked.current) return;
    asked.current = true;
    if (window.confirm(message)) blocker.proceed();
    else blocker.reset();
  }, [blocker, message]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
}
