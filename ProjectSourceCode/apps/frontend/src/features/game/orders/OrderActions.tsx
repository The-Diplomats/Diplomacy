import type { BoardState, OrderInput } from '@diplomacy/contracts';
import { ArrowRight, Hand, HandMetal, Plus, Ship, Trash2, Undo2 } from 'lucide-react';
import type { ReactNode } from 'react';

import { Button } from '../../../components/ui/button';
import { Separator } from '../../../components/ui/separator';
import { locationName } from '../names';
import { OrdersLoadFailed } from './OrdersLoadFailed';
import { type Pick, provinceOf, type TargetedAction } from './targeting';
import type { OrderEntry } from './use-orders';
import { orderAction } from './wording';

const TARGETED: { action: TargetedAction; label: string; icon: ReactNode }[] = [
  { action: 'move', label: 'Move', icon: <ArrowRight /> },
  { action: 'retreat', label: 'Retreat', icon: <Undo2 /> },
  { action: 'support', label: 'Support', icon: <HandMetal /> },
  { action: 'convoy', label: 'Convoy', icon: <Ship /> },
];

type Props = {
  provinceId: string;
  board?: BoardState;
  entry: OrderEntry;
  onPick: (pick: Pick) => void;
  onOrder: (order: OrderInput) => void;
};

/** The orders the player can give from this province, and the one they gave. */
export function OrderActions({ provinceId, board, entry, onPick, onOrder }: Props) {
  if (entry.loadError) {
    return (
      <>
        <Separator />
        <div className="p-3">
          <OrdersLoadFailed error={entry.loadError} onRetry={entry.retry} />
        </div>
      </>
    );
  }
  const here = entry.legal.filter((order) => provinceOf(order.unit) === provinceId);
  if (here.length === 0) {
    return null;
  }
  const unitOrders = here.filter((order) => order.action !== 'build');
  const builds = here.filter((order) => order.action === 'build');
  const unit = unitOrders[0]?.unit;
  const given = entry.orders.find((order) => provinceOf(order.unit) === provinceId);
  const refused = given ? entry.rejected.get(given.unit) : undefined;
  const direct = (action: 'hold' | 'disband') =>
    unitOrders.find((order) => order.action === action);

  return (
    <>
      <Separator />
      <div className="flex flex-col gap-2 p-2">
        {given && (
          <div className="flex items-center justify-between gap-2 rounded-md bg-muted px-2 py-1.5 text-xs">
            <span className="text-foreground">
              {given.action === 'build' ? 'Builds' : 'Ordered:'} {orderAction(given, board)}
            </span>
            <Button variant="ghost" size="sm" onClick={() => entry.clearOrder(given.unit)}>
              Clear
            </Button>
          </div>
        )}
        {refused && <p className="px-2 text-xs text-destructive">Not saved: {refused}</p>}
        <div className="grid grid-cols-4 gap-1">
          {direct('hold') && (
            <ActionButton icon={<Hand />} label="Hold" onClick={() => onOrder(direct('hold')!)} />
          )}
          {unit &&
            TARGETED.filter(({ action }) =>
              unitOrders.some((order) => order.action === action),
            ).map(({ action, label, icon }) => (
              <ActionButton
                key={action}
                icon={icon}
                label={label}
                onClick={() => onPick({ unit, action })}
              />
            ))}
          {direct('disband') && (
            <ActionButton
              icon={<Trash2 />}
              label="Disband"
              onClick={() => onOrder(direct('disband')!)}
            />
          )}
          {builds.map(
            (order) =>
              order.action === 'build' && (
                <ActionButton
                  key={`${order.unit}-${order.unitType}`}
                  icon={<Plus />}
                  label={buildLabel(order.unitType, order.unit)}
                  onClick={() => onOrder(order)}
                />
              ),
          )}
        </div>
      </div>
    </>
  );
}

function ActionButton({
  icon,
  label,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col items-center gap-1 rounded-md px-2 py-2 text-center text-xs font-medium text-foreground transition hover:bg-accent"
    >
      <span className="[&_svg]:h-4 [&_svg]:w-4">{icon}</span>
      <span>{label}</span>
    </button>
  );
}

function buildLabel(unitType: 'army' | 'fleet', site: string): string {
  const coast = site.includes('/') ? ` ${locationName(site).replace(/^[^(]*\(|\)$/g, '')}` : '';
  return unitType === 'army' ? 'Build army' : `Build fleet${coast}`;
}
