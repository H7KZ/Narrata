/**
 * Fan-out of "session X has new events" from the one LISTEN connection to every open SSE stream of
 * this replica. Streams re-read the events table on a wake-up, so a missed notification only delays
 * an event until the next heartbeat or wake-up.
 */
import { CHANNELS, type Listener } from "../db/notify";

export interface EventHub {
  subscribe(sessionId: string, wake: () => void): () => void;
  /** Wakes every stream (after a reconnect of the listener). */
  wakeAll(): void;
  close(): void;
}

export function createEventHub(listener: Listener | null): EventHub {
  const subs = new Map<string, Set<() => void>>();
  const wakeAll = () => {
    for (const set of subs.values()) for (const fn of set) fn();
  };
  const off = listener?.on(CHANNELS.events, (payload) => {
    const sessionId = payload.split(":")[0] ?? "";
    for (const fn of subs.get(sessionId) ?? []) fn();
  });
  listener?.onReconnect(wakeAll);
  return {
    subscribe(sessionId, wake) {
      const set = subs.get(sessionId) ?? new Set();
      set.add(wake);
      subs.set(sessionId, set);
      return () => {
        set.delete(wake);
        if (set.size === 0) subs.delete(sessionId);
      };
    },
    wakeAll,
    close() {
      off?.();
      subs.clear();
    },
  };
}
