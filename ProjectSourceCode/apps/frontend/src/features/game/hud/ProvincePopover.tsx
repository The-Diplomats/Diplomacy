import type { BoardState } from '@diplomacy/contracts';
import { ArrowRight, Hand, HandMetal, Ship, X } from 'lucide-react';

import { FLAG_URL } from '../../../assets/flags';
import { Button } from '../../../components/ui/button';
import { Card } from '../../../components/ui/card';
import { Separator } from '../../../components/ui/separator';
import { POWER_COLORS } from '../../map/powers';
import { POWER_NAMES, type ProvinceFacts, provinceFacts } from '../names';

type Props = {
  provinceId: string;
  board?: BoardState;
  x: number;
  y: number;
  onClose: () => void;
};

export function ProvincePopover({ provinceId, board, x, y, onClose }: Props) {
  const facts = provinceFacts(provinceId, board);
  const owner = facts?.owner ?? null;
  const flag = owner ? FLAG_URL[owner] : null;
  const ownerColor = owner ? POWER_COLORS[owner].fill : null;
  const standing = facts ? standingOf(facts, board !== undefined) : '';

  return (
    <div
      className="pointer-events-auto absolute z-30"
      style={{ left: x, top: y, transform: 'translate(-50%, calc(-100% - 12px))' }}
    >
      <Card
        size="sm"
        className="w-72 gap-0 overflow-hidden bg-card/95 p-0 shadow-xl backdrop-blur-sm"
      >
        <div
          className="flex items-center justify-between gap-3 px-4 py-3"
          style={ownerColor ? { backgroundColor: `${ownerColor}20` } : undefined}
        >
          <div className="flex items-center gap-3">
            {flag ? (
              <img
                src={flag}
                alt=""
                draggable={false}
                className="h-10 w-10 shrink-0 rounded ring-1 ring-border shadow-sm"
              />
            ) : (
              <div className="h-10 w-10 shrink-0 rounded bg-muted ring-1 ring-border" />
            )}
            <div className="flex flex-col">
              <div className="text-base font-bold text-foreground">
                {facts?.name ?? provinceId.toUpperCase()}
              </div>
              <div className="text-xs text-muted-foreground">
                <span className="font-mono">{provinceId.toUpperCase()}</span>
                {standing && ` · ${standing}`}
              </div>
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label="Close"
            className="shrink-0"
          >
            <X />
          </Button>
        </div>
        <Separator />
        <div className="grid grid-cols-4 gap-1 p-2">
          <ActionButton icon={<ArrowRight />} label="Move" />
          <ActionButton icon={<Hand />} label="Hold" />
          <ActionButton icon={<HandMetal />} label="Support" />
          <ActionButton icon={<Ship />} label="Convoy" />
        </div>
      </Card>
    </div>
  );
}

function ActionButton({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <button
      type="button"
      className="flex flex-col items-center gap-1 rounded-md px-2 py-2 text-xs font-medium text-foreground transition hover:bg-accent"
    >
      <span className="[&_svg]:h-4 [&_svg]:w-4">{icon}</span>
      <span>{label}</span>
    </button>
  );
}

// Without a board, who holds a centre isn't known, so it isn't called unowned.
function standingOf(facts: ProvinceFacts, boardLoaded: boolean): string {
  if (!facts.supplyCenter) {
    return facts.kind;
  }
  if (!boardLoaded) {
    return 'Supply centre';
  }
  return facts.owner ? `Supply centre of ${POWER_NAMES[facts.owner]}` : 'Unowned supply centre';
}
