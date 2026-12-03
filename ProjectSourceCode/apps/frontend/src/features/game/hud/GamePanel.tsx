import type { BoardState, OrderInput } from '@diplomacy/contracts';
import { ChevronsLeft, ChevronsRight, ScrollText } from 'lucide-react';

import { Button } from '../../../components/ui/button';
import { Card } from '../../../components/ui/card';
import { Separator } from '../../../components/ui/separator';
import { OrdersLoadFailed } from '../orders/OrdersLoadFailed';
import type { OrderEntry } from '../orders/use-orders';
import { orderAction, unitLabel } from '../orders/wording';

type Props = {
  expanded: boolean;
  onToggle: () => void;
  entry: OrderEntry;
  board?: BoardState;
};

type Row = { unit: string; order?: OrderInput };

export function GamePanel({ expanded, onToggle, entry, board }: Props) {
  const rows = orderRows(entry);
  const ordered = rows.filter((row) => row.order).length;
  const count = entry.loading ? '' : `${ordered}/${rows.length}`;
  const canBuild = entry.legal.some((order) => order.action === 'build');

  if (!expanded) {
    return (
      <button
        type="button"
        onClick={onToggle}
        aria-label="Expand orders"
        className="pointer-events-auto flex w-10 flex-col items-center gap-1.5 rounded-lg bg-card/95 py-2.5 shadow-lg ring-1 ring-border backdrop-blur-sm transition hover:bg-card hover:shadow-xl"
      >
        <ScrollText className="h-5 w-5 text-foreground" />
        <span
          className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase"
          style={{ writingMode: 'vertical-rl', textOrientation: 'upright' }}
        >
          Orders
        </span>
        <span className="text-[10px] font-bold tabular-nums text-foreground">{count}</span>
        <ChevronsRight className="h-3 w-3 text-muted-foreground" />
      </button>
    );
  }

  return (
    <Card className="pointer-events-auto flex w-80 flex-col gap-0 overflow-hidden bg-card/95 p-0 shadow-xl backdrop-blur-sm">
      <div className="flex items-center justify-between px-4 py-3">
        <div className="flex items-center gap-2">
          <ScrollText className="h-4 w-4 text-muted-foreground" />
          <span className="text-sm font-semibold text-foreground">Orders</span>
          <span className="text-xs text-muted-foreground">{count}</span>
          {entry.saving && <span className="text-xs text-muted-foreground">Saving…</span>}
        </div>
        <Button variant="ghost" size="icon-sm" onClick={onToggle} aria-label="Collapse">
          <ChevronsLeft />
        </Button>
      </div>
      <Separator />
      <ul className="flex max-h-[50vh] flex-col gap-2 overflow-y-auto px-4 py-3">
        {entry.loadError ? (
          <li>
            <OrdersLoadFailed error={entry.loadError} onRetry={entry.retry} />
          </li>
        ) : null}
        {entry.loading && <li className="text-xs text-muted-foreground italic">Loading orders…</li>}
        {rows.length === 0 && !entry.loading && !entry.loadError && (
          <li className="text-xs text-muted-foreground italic">
            {canBuild ? 'Click a home supply centre to build.' : 'Nothing to order this phase.'}
          </li>
        )}
        {rows.map(({ unit, order }) => {
          const refused = entry.rejected.get(unit);
          return (
            <li key={unit} className="flex flex-col gap-0.5 rounded-md bg-muted px-3 py-2 text-xs">
              <span className="font-medium text-foreground">{unitLabel(unit, board)}</span>
              <span className={order ? 'text-foreground' : 'text-muted-foreground italic'}>
                {order ? orderAction(order, board) : defaultOrder(board)}
              </span>
              {refused && <span className="text-destructive">Not saved: {refused}</span>}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

// A row per unit with a decision this phase, and one per build already placed.
function orderRows({ legal, orders }: OrderEntry): Row[] {
  const units = [
    ...new Set(legal.filter((order) => order.action !== 'build').map((order) => order.unit)),
  ];
  const builds = orders.filter((order) => order.action === 'build');
  return [
    ...units.map((unit) => ({ unit, order: orders.find((order) => order.unit === unit) })),
    ...builds.map((order) => ({ unit: order.unit, order })),
  ];
}

function defaultOrder(board?: BoardState): string {
  switch (board?.phaseType) {
    case 'retreat':
      return 'No order (disbands)';
    case 'build':
      return 'No order';
    default:
      return 'No order (holds)';
  }
}
