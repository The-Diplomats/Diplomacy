import type { BoardState, OrderInput, Unit } from '@diplomacy/contracts';

import { locationName } from '../names';

/** "Army in Paris", from the unit standing (or dislodged) there; just the place if there's none. */
export function unitLabel(location: string, board?: BoardState): string {
  const unit = unitAt(location, board);
  return unit ? `${unitTypeName(unit.type)} in ${locationName(location)}` : locationName(location);
}

/** What the order has the unit do: "moves to Burgundy", "supports the army in Wales holding". */
export function orderAction(order: OrderInput, board?: BoardState): string {
  switch (order.action) {
    case 'hold':
      return 'holds';
    case 'move':
      return `moves to ${locationName(order.to)}${order.viaConvoy ? ' by convoy' : ''}`;
    case 'support':
      return order.to
        ? `supports ${theUnitIn(order.supported, board)} to ${locationName(order.to)}`
        : `supports ${theUnitIn(order.supported, board)} holding`;
    case 'convoy':
      return `convoys ${theUnitIn(order.army, board)} to ${locationName(order.to)}`;
    case 'retreat':
      return `retreats to ${locationName(order.to)}`;
    case 'disband':
      return 'disbands';
    case 'build':
      return `builds ${order.unitType === 'army' ? 'an army' : 'a fleet'}`;
  }
}

function unitAt(location: string, board?: BoardState): Unit | undefined {
  if (!board) {
    return undefined;
  }
  const standing = board.units.find((unit) => unit.location === location);
  const dislodged = board.dislodged.find(({ unit }) => unit.location === location)?.unit;
  // In a retreat the unit being ordered is the dislodged one, not the attacker that took its place.
  return board.phaseType === 'retreat' ? (dislodged ?? standing) : (standing ?? dislodged);
}

// Support and convoy name a province; the unit there may stand on one of its coasts.
function theUnitIn(province: string, board?: BoardState): string {
  const unit = board?.units.find((candidate) => candidate.location.split('/')[0] === province);
  return unit
    ? `the ${unitTypeName(unit.type).toLowerCase()} in ${locationName(province)}`
    : locationName(province);
}

function unitTypeName(type: Unit['type']): string {
  return type === 'army' ? 'Army' : 'Fleet';
}
