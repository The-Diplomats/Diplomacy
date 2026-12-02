import type { ServerToClientEvents } from '@diplomacy/contracts';

import type { GameSocket } from '../api/socket';

type Listener = (...args: never[]) => void;

/**
 * Stands in for the game socket: records room joins and acks them, and lets a test play server
 * events, a dropped connection, a refused join, or a reconnect that gives up.
 */
export function createFakeSocket() {
  const listeners = new Map<string, Set<Listener>>();
  const managerListeners = new Map<string, Set<Listener>>();
  const joins: string[] = [];
  let joinAllowed = true;

  const fake = {
    connected: false,
    on(event: string, listener: Listener) {
      add(listeners, event, listener);
      return fake;
    },
    off(event: string, listener: Listener) {
      listeners.get(event)?.delete(listener);
      return fake;
    },
    emit(event: string, payload: { gameId: string }, ack: (result: { ok: boolean }) => void) {
      if (event === 'game:join') {
        joins.push(payload.gameId);
        ack({ ok: joinAllowed });
      }
      return fake;
    },
    connect() {
      fake.connected = true;
      fire(listeners, 'connect');
      return fake;
    },
    disconnect() {
      fake.connected = false;
      return fake;
    },
    io: {
      on(event: string, listener: Listener) {
        add(managerListeners, event, listener);
      },
      off(event: string, listener: Listener) {
        managerListeners.get(event)?.delete(listener);
      },
    },
  };

  return {
    socket: fake as unknown as GameSocket,
    joins,
    serverEmit<Event extends keyof ServerToClientEvents>(
      event: Event,
      ...args: Parameters<ServerToClientEvents[Event]>
    ) {
      fire(listeners, event, ...args);
    },
    refuseJoins() {
      joinAllowed = false;
    },
    dropConnection() {
      fake.connected = false;
      fire(listeners, 'disconnect', 'transport close');
    },
    reconnect() {
      fake.connected = true;
      fire(listeners, 'connect');
    },
    closeFromServer() {
      fake.connected = false;
      fire(listeners, 'disconnect', 'io server disconnect');
    },
    giveUpReconnecting() {
      fire(managerListeners, 'reconnect_failed');
    },
    listenerCount() {
      return [...listeners.values(), ...managerListeners.values()].reduce(
        (total, set) => total + set.size,
        0,
      );
    },
  };
}

function add(map: Map<string, Set<Listener>>, event: string, listener: Listener) {
  const set = map.get(event) ?? new Set();
  set.add(listener);
  map.set(event, set);
}

function fire(map: Map<string, Set<Listener>>, event: string, ...args: unknown[]) {
  for (const listener of map.get(event) ?? []) {
    (listener as (...values: unknown[]) => void)(...args);
  }
}
