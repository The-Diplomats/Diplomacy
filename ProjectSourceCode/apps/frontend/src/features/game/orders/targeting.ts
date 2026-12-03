import type { OrderInput } from '@diplomacy/contracts';

/** Orders whose target is chosen on the map. */
export type TargetedAction = 'move' | 'retreat' | 'support' | 'convoy';

/**
 * A targeted order being put together: the unit and action, plus the first choice for the two-step
 * ones (which unit a support backs, which army a convoy carries).
 */
export type Pick = {
  unit: string;
  action: TargetedAction;
  supported?: string;
  army?: string;
};

export type PickStep = {
  /** The legal orders still possible. */
  orders: OrderInput[];
  /** The province the player clicks to choose `order` at this step. */
  provinceFor: (order: OrderInput) => string;
  /** Whether a click here finishes the order, or only makes the first of two choices. */
  final: boolean;
};

export function pickStep(pick: Pick, legal: readonly OrderInput[]): PickStep {
  const forUnit = legal.filter((order) => order.unit === pick.unit && order.action === pick.action);
  switch (pick.action) {
    case 'move':
    case 'retreat':
      return {
        orders: forUnit,
        provinceFor: (order) => ('to' in order && order.to ? provinceOf(order.to) : ''),
        final: true,
      };
    case 'support':
      if (!pick.supported) {
        return {
          orders: forUnit,
          provinceFor: (order) => (order.action === 'support' ? order.supported : ''),
          final: false,
        };
      }
      // Clicking the supported unit again backs it holding.
      return {
        orders: forUnit.filter(
          (order) => order.action === 'support' && order.supported === pick.supported,
        ),
        provinceFor: (order) => (order.action === 'support' ? (order.to ?? order.supported) : ''),
        final: true,
      };
    case 'convoy':
      if (!pick.army) {
        return {
          orders: forUnit,
          provinceFor: (order) => (order.action === 'convoy' ? order.army : ''),
          final: false,
        };
      }
      return {
        orders: forUnit.filter((order) => order.action === 'convoy' && order.army === pick.army),
        provinceFor: (order) => (order.action === 'convoy' ? order.to : ''),
        final: true,
      };
  }
}

/** The provinces to highlight for this step. */
export function pickTargets(step: PickStep): Set<string> {
  return new Set(step.orders.map(step.provinceFor).filter(Boolean));
}

export type PickResult =
  | { kind: 'ignored' }
  | { kind: 'next'; pick: Pick }
  | { kind: 'done'; order: OrderInput }
  // One province, several orders: a fleet's coasts, or moving directly versus by convoy.
  | { kind: 'choose'; orders: OrderInput[] };

/** What clicking `province` does to the pick. */
export function clickTarget(
  pick: Pick,
  province: string,
  legal: readonly OrderInput[],
): PickResult {
  const step = pickStep(pick, legal);
  const matches = step.orders.filter((order) => step.provinceFor(order) === province);
  const [only] = matches;
  if (!only) {
    return { kind: 'ignored' };
  }
  if (!step.final) {
    return pick.action === 'support'
      ? { kind: 'next', pick: { ...pick, supported: province } }
      : { kind: 'next', pick: { ...pick, army: province } };
  }
  return matches.length === 1 ? { kind: 'done', order: only } : { kind: 'choose', orders: matches };
}

export function provinceOf(location: string): string {
  return location.split('/')[0] ?? location;
}
