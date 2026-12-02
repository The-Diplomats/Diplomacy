import type { BoardState } from '@diplomacy/contracts';

import { FLAG_URL } from '../../../assets/flags';
import { type HoverStore, useHoveredProvince } from '../hover';
import { provinceFacts } from '../names';

type Props = {
  hover: HoverStore;
  selectedProvinceId?: string;
  board?: BoardState;
};

/** The hovered province, else the selected one. */
export function ProvinceInfoPill({ hover, selectedProvinceId, board }: Props) {
  const provinceId = useHoveredProvince(hover) ?? selectedProvinceId;
  const facts = provinceId ? provinceFacts(provinceId, board) : null;
  if (!provinceId || !facts) {
    return null;
  }
  return (
    <div className="pointer-events-none flex items-center gap-2 rounded-full bg-card/95 px-4 py-2 text-xs shadow-lg ring-1 ring-border backdrop-blur-sm">
      {facts.owner && (
        <img src={FLAG_URL[facts.owner]} alt="" draggable={false} className="h-4 w-4 rounded-sm" />
      )}
      <span className="flex items-baseline gap-1.5 leading-none">
        <span className="font-bold text-card-foreground">{facts.name}</span>
        <span className="font-mono text-[10px] text-muted-foreground">
          {provinceId.toUpperCase()}
        </span>
      </span>
    </div>
  );
}
