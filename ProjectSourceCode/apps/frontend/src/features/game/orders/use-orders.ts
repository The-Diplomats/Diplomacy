import type { Order, OrderInput } from '@diplomacy/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { ApiError } from '../../../api/client';
import { problemMessage } from '../../../api/errors';
import { getLegalOrders, getMyOrders, saveOrders } from '../api';
import { gameQueryKey, phaseWritesScope } from '../hooks';
import { patchReadiness } from '../ready/use-readiness';
import { provinceOf } from './targeting';

// Under the game's key, so whatever refreshes the game (a resolved phase, a reconnect) refreshes these.
// Keyed by phase too, so the last phase's orders never show on the next phase's board.
export function ordersQueryKey(gameId: string, phaseId: string | undefined) {
  return ['games', gameId, 'orders', phaseId] as const;
}

export function legalOrdersQueryKey(gameId: string, phaseId: string | undefined) {
  return ['games', gameId, 'legal-orders', phaseId] as const;
}

export type OrderEntry = {
  /** The caller's orders this phase, including changes still saving. */
  orders: OrderInput[];
  /** Every order the caller may give this phase. */
  legal: OrderInput[];
  /** Units whose last order the server refused, with its reason. */
  rejected: ReadonlyMap<string, string>;
  loading: boolean;
  saving: boolean;
  /** Why the orders couldn't load, if they couldn't. */
  loadError: unknown;
  retry: () => void;
  setOrder: (order: OrderInput) => void;
  clearOrder: (unit: string) => void;
};

type Save = { phaseId: string; orders: OrderInput[]; seq: number };

// Shared empty values, so a component reading them before the data arrives doesn't re-render.
const NONE: Order[] = [];
const NO_LEGAL_ORDERS: OrderInput[] = [];
const NO_REJECTIONS: ReadonlyMap<string, string> = new Map();

/**
 * Each change shows at once and saves the whole set; saves run one at a time in the order they were
 * made, so the last one carries every change.
 */
export function useOrders(gameId: string, phaseId: string | undefined): OrderEntry {
  const queryClient = useQueryClient();
  const key = ordersQueryKey(gameId, phaseId);
  const latest = useRef(0);
  // The set the newest save sends. A refetch landing before that save does would drop its change
  // from the cache, so the next change builds on this instead.
  const unsaved = useRef<{ phaseId: string; orders: Order[] } | null>(null);
  const [rejected, setRejected] = useState<{ phaseId?: string; units: Map<string, string> }>({
    units: new Map(),
  });

  const mine = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => getMyOrders(gameId, signal),
    enabled: phaseId !== undefined,
  });
  const legal = useQuery({
    queryKey: legalOrdersQueryKey(gameId, phaseId),
    queryFn: ({ signal }) => getLegalOrders(gameId, signal),
    enabled: phaseId !== undefined,
  });

  const save = useMutation({
    scope: phaseWritesScope(gameId),
    // A save waiting its turn runs with the latest options, so its phase comes with what it saves.
    mutationFn: (save: Save) => saveOrders(gameId, save.phaseId, save.orders),
    onSuccess: (saved, { phaseId: savedPhaseId, seq }) => {
      // Changing orders takes back a ready; the server has done the same.
      patchReadiness(queryClient, gameId, savedPhaseId, { ready: false });
      // An earlier save finishing mustn't undo a later change still on its way.
      if (seq === latest.current) {
        // A refetch sent before this save landed would bring back the set it replaced.
        const key = ordersQueryKey(gameId, savedPhaseId);
        void queryClient.cancelQueries({ queryKey: key });
        queryClient.setQueryData(key, saved);
      }
    },
    onSettled: (_saved, _error, { seq }) => {
      if (seq === latest.current) {
        unsaved.current = null;
      }
    },
    onError: (error, { phaseId: savedPhaseId, orders, seq }) => {
      // A later change has replaced this one, and its own save reports how it went.
      if (seq !== latest.current) {
        return;
      }
      if (error instanceof ApiError && error.status === 409) {
        toast.info('The phase moved on before your order was saved.', {
          id: `phase-moved-${gameId}`,
        });
        void queryClient.invalidateQueries({ queryKey: gameQueryKey(gameId) });
        return;
      }
      if (error instanceof ApiError && error.problems) {
        const units = new Map<string, string>();
        for (const { index, reason } of error.problems) {
          const order = orders[index];
          // A refused build leaves no row to mark once the orders reload without it.
          if (order?.action === 'build') {
            toast.error(`Build not saved: ${reason}`);
          } else if (order) {
            units.set(order.unit, reason);
          }
        }
        setRejected({ phaseId: savedPhaseId, units });
      } else {
        toast.error(problemMessage(error), { id: `orders-failed-${gameId}` });
      }
      void queryClient.invalidateQueries({ queryKey: ordersQueryKey(gameId, savedPhaseId) });
    },
  });

  const { mutate } = save;
  const submit = useCallback(
    (change: (current: Order[]) => Order[], unit: string) => {
      const key = ordersQueryKey(gameId, phaseId);
      const current = queryClient.getQueryData<Order[]>(key);
      // Saving replaces the whole set, so it waits for the set already saved.
      if (phaseId === undefined || current === undefined) {
        return;
      }
      setRejected((before) => {
        if (!before.units.has(unit)) {
          return before;
        }
        const units = new Map(before.units);
        units.delete(unit);
        return { ...before, units };
      });
      // Read at the moment of the change, so two changes in one render both count.
      const next = change(unsaved.current?.phaseId === phaseId ? unsaved.current.orders : current);
      unsaved.current = { phaseId, orders: next };
      void queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData(key, next);
      latest.current += 1;
      mutate({ phaseId, orders: next.map(({ order }) => order), seq: latest.current });
    },
    [gameId, mutate, phaseId, queryClient],
  );
  const setOrder = useCallback(
    (order: OrderInput) =>
      submit(
        (current) => [
          // By province: a fleet build names its coast, so it replaces an army build there too.
          ...current.filter((saved) => provinceOf(saved.order.unit) !== provinceOf(order.unit)),
          { id: `pending-${order.unit}`, order, result: null },
        ],
        order.unit,
      ),
    [submit],
  );
  const clearOrder = useCallback(
    (unit: string) =>
      submit((current) => current.filter((saved) => saved.order.unit !== unit), unit),
    [submit],
  );

  const { refetch: refetchMine } = mine;
  const { refetch: refetchLegal } = legal;
  const retry = useCallback(() => {
    void refetchMine();
    void refetchLegal();
  }, [refetchLegal, refetchMine]);

  const orders = useMemo(() => (mine.data ?? NONE).map(({ order }) => order), [mine.data]);
  return {
    orders,
    // None until the saved set has loaded, since a change made before then would overwrite it.
    legal: (mine.data && legal.data) || NO_LEGAL_ORDERS,
    rejected: rejected.phaseId === phaseId ? rejected.units : NO_REJECTIONS,
    loading: phaseId !== undefined && (mine.isPending || legal.isPending),
    saving: save.isPending,
    loadError: mine.error ?? legal.error,
    retry,
    setOrder,
    clearOrder,
  };
}
