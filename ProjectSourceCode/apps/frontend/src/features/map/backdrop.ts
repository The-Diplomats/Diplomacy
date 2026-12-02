import { useEffect, useSyncExternalStore } from 'react';

let requests = 0;
const listeners = new Set<() => void>();

export function useBlurredBackdrop(): void {
  useEffect(() => {
    requests += 1;
    notify();
    return () => {
      requests -= 1;
      notify();
    };
  }, []);
}

export function useBackdropRequested(): boolean {
  return useSyncExternalStore(subscribe, () => requests > 0);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}
