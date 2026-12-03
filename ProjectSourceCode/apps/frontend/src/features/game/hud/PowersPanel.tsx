import type { BoardState, Player } from '@diplomacy/contracts';
import { Crown, Lock } from 'lucide-react';
import { useRef, useState } from 'react';

import { FLAG_URL } from '../../../assets/flags';
import mapThumbnail from '../../../assets/map-thumbnail.webp';
import { type Power, POWER_COLORS } from '../../map/powers';
import { POWER_NAMES } from '../names';
import { OWN_POWER_ACCENT } from './own-power-accent';

type PlayablePower = Exclude<Power, 'neutral' | 'water'>;

const POWERS: Array<{ id: PlayablePower; label: string }> = [
  { id: 'england', label: 'England' },
  { id: 'france', label: 'France' },
  { id: 'germany', label: 'Germany' },
  { id: 'italy', label: 'Italy' },
  { id: 'austria', label: 'Austria' },
  { id: 'russia', label: 'Russia' },
  { id: 'turkey', label: 'Turkey' },
];

type Size = 'sm' | 'lg';

const SIZE_CLASSES: Record<
  Size,
  {
    anchor: string;
    panel: string;
    tile: string;
    swatch: string;
    label: string;
    labelIcon: string;
    anchorIcon: string;
    anchorLabel: string;
  }
> = {
  sm: {
    anchor: 'h-[72px] w-[72px]',
    panel: 'h-[72px]',
    tile: 'w-[58px]',
    swatch: 'h-11 w-11',
    label: 'text-[10px]',
    labelIcon: 'h-3.5 w-3.5',
    anchorIcon: 'h-3.5 w-3.5',
    anchorLabel: 'text-[10px]',
  },
  lg: {
    anchor: 'h-[96px] w-[96px]',
    panel: 'h-[96px]',
    tile: 'w-[72px]',
    swatch: 'h-14 w-14',
    label: 'text-xs',
    labelIcon: 'h-4 w-4',
    anchorIcon: 'h-4 w-4',
    anchorLabel: 'text-xs',
  },
};

type Props = {
  activePower: Exclude<Power, 'neutral' | 'water'> | null;
  onSelect: (power: Exclude<Power, 'neutral' | 'water'> | null) => void;
  size?: Size;
  floatHover?: boolean;
  board?: BoardState;
  viewerPower?: Power;
  players?: Player[];
};

export function PowersPanel({
  activePower,
  onSelect,
  size = 'sm',
  floatHover = false,
  board,
  viewerPower,
  players,
}: Props) {
  const [hovered, setHovered] = useState(false);
  const activeColor = activePower ? POWER_COLORS[activePower].fill : null;
  const c = SIZE_CLASSES[size];

  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = () => {
    if (hideTimer.current) {
      clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
    setHovered(true);
  };
  const hide = () => {
    if (hideTimer.current) {
      clearTimeout(hideTimer.current);
    }
    hideTimer.current = setTimeout(() => {
      setHovered(false);
      hideTimer.current = null;
    }, 180);
  };

  return (
    <div
      className="pointer-events-auto relative flex items-stretch gap-2"
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
    >
      <button
        type="button"
        onClick={() => onSelect(null)}
        className={`relative shrink-0 overflow-hidden rounded shadow-lg ring-2 ring-background transition-all hover:ring-4 ${c.anchor}`}
        style={activeColor ? { backgroundColor: activeColor } : undefined}
        aria-label="Powers"
      >
        {!activeColor && (
          <img
            src={mapThumbnail}
            alt=""
            className="absolute inset-0 h-full w-full object-cover object-center"
          />
        )}
        <div className="absolute inset-0 bg-black/30" />
        <div className="absolute inset-x-0 bottom-1 flex items-center justify-center gap-1">
          <Crown className={`${c.anchorIcon} text-white drop-shadow`} />
          <span className={`${c.anchorLabel} font-semibold text-white drop-shadow`}>Powers</span>
        </div>
      </button>

      <div
        onMouseEnter={show}
        onMouseLeave={hide}
        className={`flex items-center gap-0.5 rounded bg-card/95 p-1 shadow-lg ring-2 ring-background backdrop-blur-sm transition-all duration-200 ${c.panel} ${
          floatHover ? 'absolute top-0 left-[calc(100%+8px)] z-20' : ''
        } ${hovered ? 'opacity-100' : 'pointer-events-none translate-x-[-6px] opacity-0'}`}
      >
        {POWERS.map((power) => {
          const active = activePower === power.id;
          const mine = viewerPower === power.id;
          const seat = players?.find((player) => player.power === power.id);
          const centers = board ? supplyCentersOf(board, power.id) : null;
          const out = board ? centers === 0 && !hasUnits(board, power.id) : false;
          return (
            <button
              key={power.id}
              type="button"
              onClick={() => onSelect(active ? null : power.id)}
              className={`group flex h-full flex-col items-center justify-center gap-0.5 rounded transition ${c.tile} ${
                active ? 'bg-accent' : mine ? 'hover:bg-(--own-power)/15' : ''
              } ${out ? 'opacity-40' : ''}`}
              aria-label={[
                POWER_NAMES[power.id],
                mine ? 'you' : null,
                seat ? absence(seat) : null,
                centers === null ? null : out ? 'out of the game' : supplyCentreCount(centers),
              ]
                .filter(Boolean)
                .join(', ')}
              aria-pressed={active}
              style={mine ? OWN_POWER_ACCENT : undefined}
            >
              <span className="relative">
                <img
                  src={FLAG_URL[power.id]}
                  alt=""
                  draggable={false}
                  className={`rounded shadow-sm ring-1 transition ${c.swatch} ${
                    active
                      ? 'ring-2 ring-foreground'
                      : mine
                        ? 'ring-2 ring-(--own-power) dark:ring-(--own-power-dark)'
                        : 'ring-border group-hover:ring-2 group-hover:ring-foreground'
                  }`}
                />
                {seat?.locked ? (
                  <span
                    title="Seat locked"
                    className="absolute -top-1.5 -left-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-foreground text-background shadow"
                  >
                    <Lock className="h-2.5 w-2.5" />
                  </span>
                ) : seat && seat.afkCounter > 0 ? (
                  <span
                    title={absence(seat) ?? undefined}
                    className="absolute -top-1.5 -left-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold text-white tabular-nums shadow"
                  >
                    {seat.afkCounter}
                  </span>
                ) : null}
                {centers !== null && (
                  <span className="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-foreground px-1 text-[10px] font-bold text-background tabular-nums shadow">
                    {centers}
                  </span>
                )}
              </span>
              <span
                className={`${c.label} ${
                  mine
                    ? 'font-bold text-(--own-power) dark:text-(--own-power-dark)'
                    : 'font-medium text-card-foreground'
                }`}
              >
                {power.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function supplyCentersOf(board: BoardState, power: PlayablePower): number {
  return Object.values(board.supplyCenters).filter((owner) => owner === power).length;
}

// A dislodged unit still has a retreat to order, so its power isn't out yet.
function hasUnits(board: BoardState, power: PlayablePower): boolean {
  return (
    board.units.some((unit) => unit.owner === power) ||
    board.dislodged.some(({ unit }) => unit.owner === power)
  );
}

function absence({ locked, afkCounter }: Player): string | null {
  if (locked) {
    return 'seat locked';
  }
  if (afkCounter === 0) {
    return null;
  }
  return afkCounter === 1 ? 'missed a phase' : `missed ${afkCounter} phases in a row`;
}

function supplyCentreCount(count: number): string {
  return count === 1 ? '1 supply centre' : `${count} supply centres`;
}
