// Minimal observable state holder. React reads it with `useObservable` (useSyncExternalStore).

export class Observable<S extends object> {
  private listeners = new Set<() => void>();

  constructor(protected state: S) {}

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };

  /** Returns the current immutable snapshot. */
  getState = (): S => this.state;

  protected set(patch: Partial<S>): void {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((fn) => fn());
  }
}

export const newId = (): string => crypto.randomUUID();
