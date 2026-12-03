import type { OrderInput } from '@diplomacy/contracts';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { clickTarget, type Pick, pickStep, pickTargets } from './targeting';
import type { OrderEntry } from './use-orders';

type PickState = { phaseId?: string; pick: Pick | null; choices: OrderInput[] | null };

const IDLE = { pick: null, choices: null };

/** Choosing an order's target on the map. A new phase drops a pick left from the last one. */
export function useOrderPicking({ legal, setOrder }: OrderEntry, phaseId: string | undefined) {
  const [state, setState] = useState<PickState>(IDLE);
  const { pick, choices } = state.phaseId === phaseId ? state : IDLE;

  const targets = useMemo(
    () => (pick ? pickTargets(pickStep(pick, legal)) : undefined),
    [pick, legal],
  );

  const start = useCallback(
    (next: Pick | null) => setState({ phaseId, pick: next, choices: null }),
    [phaseId],
  );

  const finish = useCallback(
    (order: OrderInput) => {
      setOrder(order);
      setState({ phaseId, ...IDLE });
    },
    [phaseId, setOrder],
  );

  /** Takes a map click while picking; returns whether it was used, so it doesn't also select. */
  const click = useCallback(
    (province: string): boolean => {
      if (!pick) {
        return false;
      }
      const result = clickTarget(pick, province, legal);
      switch (result.kind) {
        case 'ignored':
          // Clicking somewhere the order can't go gives up on it and selects that place instead.
          setState({ phaseId, ...IDLE });
          return false;
        case 'next':
          setState({ phaseId, pick: result.pick, choices: null });
          return true;
        case 'done':
          finish(result.order);
          return true;
        case 'choose':
          setState({ phaseId, pick, choices: result.orders });
          return true;
      }
    },
    [finish, legal, phaseId, pick],
  );

  useEffect(() => {
    if (!pick) {
      return;
    }
    const cancel = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        start(null);
      }
    };
    window.addEventListener('keydown', cancel);
    return () => window.removeEventListener('keydown', cancel);
  }, [pick, start]);

  return { pick, choices, targets, start, finish, click };
}
