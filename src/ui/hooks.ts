import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import type { Observable } from '../app/observable';
import type { Session } from '../app/session';
import { app, type App } from '../app/app';

/** Subscribes a component to an Observable store and returns its current state. */
export function useObservable<S extends object>(o: Observable<S>): S {
  return useSyncExternalStore(o.subscribe, o.getState, o.getState);
}

export function useApp(): App {
  return app;
}

export const SessionContext = createContext<Session | null>(null);

/** The unlocked session. Only valid inside the unlocked shell. */
export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession() used outside the unlocked shell');
  return s;
}

/** Object URL for JPEG bytes, revoked on change/unmount. */
export function useObjectURL(bytes: Uint8Array<ArrayBuffer> | undefined): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!bytes) { setUrl(undefined); return; }
    const u = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [bytes]);
  return url;
}

/** Re-renders every `ms` milliseconds while `active`. */
export function useTicker(active: boolean, ms = 1000): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setN((x) => x + 1), ms);
    return () => clearInterval(t);
  }, [active, ms]);
  return n;
}
