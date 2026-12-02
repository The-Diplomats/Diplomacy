import { useSyncExternalStore } from 'react';

export type HoverStore = ReturnType<typeof createHoverStore>;

/** The province under the pointer, kept outside React state so hovering re-renders only what reads it. */
export function createHoverStore() {
  let hovered: string | null = null;
  const listeners = new Set<() => void>();
  return {
    set(id: string | null) {
      hovered = id;
      listeners.forEach((listener) => listener());
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    get: () => hovered,
  };
}

export function useHoveredProvince(store: HoverStore): string | null {
  return useSyncExternalStore(store.subscribe, store.get);
}
