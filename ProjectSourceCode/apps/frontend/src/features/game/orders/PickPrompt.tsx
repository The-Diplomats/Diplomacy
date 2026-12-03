import type { BoardState, OrderInput } from '@diplomacy/contracts';

import { Button } from '../../../components/ui/button';
import { locationName } from '../names';
import type { Pick } from './targeting';
import { orderAction, unitLabel } from './wording';

type Props = {
  pick: Pick;
  /** Orders one click matched, to choose between here. */
  choices: OrderInput[] | null;
  board?: BoardState;
  legal: readonly OrderInput[];
  onOrder: (order: OrderInput) => void;
  onCancel: () => void;
};

/** What to click while an order's target is being chosen; kept off the map so it covers nothing. */
export function PickPrompt({ pick, choices, board, legal, onOrder, onCancel }: Props) {
  return (
    <div className="pointer-events-auto mt-12 flex max-w-[min(90vw,560px)] flex-col gap-2 rounded-xl bg-card/95 px-4 py-2 text-xs shadow-lg ring-1 ring-border backdrop-blur-sm">
      <div className="flex items-center justify-between gap-3">
        <span className="font-medium text-card-foreground">{pickPrompt(pick, board, legal)}</span>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      {choices && (
        <div className="flex flex-wrap gap-1 pb-1">
          {choices.map((order) => (
            <Button
              key={JSON.stringify(order)}
              variant="outline"
              size="sm"
              onClick={() => onOrder(order)}
            >
              {orderAction(order, board)}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

function pickPrompt(
  pick: Pick,
  board: BoardState | undefined,
  legal: readonly OrderInput[],
): string {
  const unit = unitLabel(pick.unit, board);
  switch (pick.action) {
    case 'move':
      return `Click where the ${lower(unit)} moves.`;
    case 'retreat':
      return `Click where the ${lower(unit)} retreats.`;
    case 'support':
      return pick.supported
        ? supportPrompt(pick.unit, pick.supported, legal)
        : `Click the unit the ${lower(unit)} supports.`;
    case 'convoy':
      return pick.army
        ? `Click where the army in ${locationName(pick.army)} goes.`
        : `Click the army the ${lower(unit)} carries.`;
  }
}

// Offers backing the unit holding, or moving, only when that support is legal.
function supportPrompt(unit: string, supported: string, legal: readonly OrderInput[]): string {
  const supports = legal.filter(
    (order) => order.action === 'support' && order.unit === unit && order.supported === supported,
  );
  const holding = supports.some((order) => order.action === 'support' && !order.to);
  const moving = supports.some((order) => order.action === 'support' && order.to);
  const place = locationName(supported);
  if (holding && moving) {
    return `Click where the unit in ${place} moves, or that unit again to support it holding.`;
  }
  return holding
    ? `Click the unit in ${place} again to support it holding.`
    : `Click where the unit in ${place} moves.`;
}

// "Army in Paris" reads as "the army in Paris" mid-sentence; a bare place name stays as it is.
function lower(label: string): string {
  return label.replace(/^(Army|Fleet) /, (word) => word.toLowerCase());
}
