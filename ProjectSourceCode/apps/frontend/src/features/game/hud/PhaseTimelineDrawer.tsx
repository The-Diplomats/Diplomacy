import type { PhaseHistoryEntry } from '@diplomacy/contracts';
import { useEffect, useRef, useState } from 'react';

import { phaseParts } from '../../../lib/phase-format';
import { type Clock, SEASON_BG, seasonName } from '../timeline/clock';

const DRAG_THRESHOLD_PX = 4;

type Props = {
  phases: PhaseHistoryEntry[];
  /** The phase in progress, or the board the game ended on. */
  now: { clock: Clock; ended: boolean } | null;
  /** The past phase on the board, or null for the current one. */
  selectedId: string | null;
  onSelect: (phaseId: string | null) => void;
  hasEarlier: boolean;
  loadingEarlier: boolean;
  onLoadEarlier: () => void;
  /** The history couldn't load, as opposed to there being none. */
  failed: boolean;
  onRetry: () => void;
};

export function PhaseTimelineDrawer({
  phases,
  now,
  selectedId,
  onSelect,
  hasEarlier,
  loadingEarlier,
  onLoadEarlier,
  failed,
  onRetry,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const startRef = useRef<{ x: number; scrollLeft: number; moved: boolean }>({
    x: 0,
    scrollLeft: 0,
    moved: false,
  });
  const [dragging, setDragging] = useState(false);

  // Opens on the newest phases, at the right-hand end.
  useEffect(() => {
    const element = scrollRef.current;
    if (element) {
      element.scrollLeft = element.scrollWidth;
    }
  }, []);

  useEffect(() => {
    if (!dragging) {
      return;
    }
    const onMove = (event: PointerEvent) => {
      const element = scrollRef.current;
      if (!element) {
        return;
      }
      const delta = event.clientX - startRef.current.x;
      startRef.current.moved ||= Math.abs(delta) > DRAG_THRESHOLD_PX;
      element.scrollLeft = startRef.current.scrollLeft - delta;
    };
    const onUp = () => setDragging(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [dragging]);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const element = scrollRef.current;
    if (!element) {
      return;
    }
    startRef.current = { x: event.clientX, scrollLeft: element.scrollLeft, moved: false };
    setDragging(true);
  };

  // A drag that ends over a tile isn't a choice of that tile; a keyboard press (detail 0) always is.
  const select = (event: React.MouseEvent, phaseId: string | null) => {
    if (event.detail === 0 || !startRef.current.moved) {
      onSelect(phaseId);
    }
  };

  return (
    <div className="pointer-events-auto absolute inset-x-[2.5%] bottom-[3.5%] flex h-[112px] items-stretch rounded bg-card/95 py-2 pr-2 pl-[128px] shadow-xl ring-1 ring-border backdrop-blur-sm">
      <div
        ref={scrollRef}
        className={`thin-scroll flex flex-1 items-stretch overflow-x-auto select-none ${
          dragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
        onPointerDown={onPointerDown}
      >
        <div className="ml-auto flex w-max items-stretch gap-2">
          {hasEarlier && (
            <button
              type="button"
              onClick={onLoadEarlier}
              disabled={loadingEarlier}
              className="w-[120px] shrink-0 rounded-lg border border-dashed border-border text-xs text-muted-foreground transition hover:border-foreground/40 hover:text-foreground disabled:opacity-60"
            >
              {loadingEarlier ? 'Loading…' : 'Load earlier'}
            </button>
          )}
          {failed && (
            <span className="flex items-center gap-2 self-center px-4 text-xs text-muted-foreground">
              <span>Couldn't load the earlier phases.</span>
              <button
                type="button"
                onClick={onRetry}
                className="font-medium text-foreground underline underline-offset-2"
              >
                Retry
              </button>
            </span>
          )}
          {phases.length === 0 && !now && !failed && (
            <span className="self-center px-4 text-xs text-muted-foreground italic">
              No phases yet.
            </span>
          )}
          {phases.map((phase) => (
            <PhaseTile
              key={phase.id}
              clock={phase}
              selected={selectedId === phase.id}
              onClick={(event) => select(event, phase.id)}
            />
          ))}
          {now && (
            <PhaseTile
              clock={now.clock}
              selected={selectedId === null}
              label={now.ended ? 'Final board' : 'Now'}
              final={now.ended}
              onClick={(event) => select(event, null)}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function PhaseTile({
  clock,
  selected,
  label,
  final = false,
  onClick,
}: {
  clock: Clock;
  selected: boolean;
  label?: string;
  /** The board an ended game finished on: its clock is a phase that never ran, so it isn't shown. */
  final?: boolean;
  onClick: (event: React.MouseEvent) => void;
}) {
  const season = final ? 'Winter' : seasonName(clock);
  const { when, phase } = final ? { when: 'Final board', phase: 'Game over' } : phaseParts(clock);
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      aria-label={
        final
          ? `Final board, ${clock.year}`
          : label
            ? `${label}: ${when} ${phase}`
            : `${when} ${phase}`
      }
      className={`relative flex h-full w-[180px] shrink-0 flex-col items-center justify-center rounded-lg border bg-clip-padding transition-shadow ${SEASON_BG[season]} ${
        selected
          ? 'border-2 border-foreground'
          : 'border-border hover:border-foreground/40 hover:shadow-md hover:shadow-foreground/15'
      }`}
    >
      {label && !final && (
        <span className="absolute top-1.5 right-2 text-[9px] font-bold tracking-wider text-foreground uppercase">
          {label}
        </span>
      )}
      <span className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
        {final ? 'Final board' : season}
      </span>
      <span className="text-3xl font-bold text-foreground">{clock.year}</span>
      <span className="text-[10px] tracking-wider text-muted-foreground uppercase">{phase}</span>
    </button>
  );
}
