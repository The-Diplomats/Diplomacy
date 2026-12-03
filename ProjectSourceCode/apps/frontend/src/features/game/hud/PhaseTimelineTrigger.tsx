import { ChevronsDown, ChevronsUp, Clock as ClockIcon } from 'lucide-react';

import { type Clock, SEASON_BG, seasonName } from '../timeline/clock';

const SEASON_LABEL = { Spring: 'SP', Fall: 'FA', Winter: 'WI' } as const;

type Props = {
  open: boolean;
  /** The last few phases, oldest first, ending with the one on the board now. */
  preview: Array<{ key: string; clock: Clock; current: boolean; final?: boolean }>;
  onClick: () => void;
};

export function PhaseTimelineTrigger({ open, preview, onClick }: Props) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={open ? 'Collapse phase timeline' : 'Open phase timeline'}
      className="pointer-events-auto flex items-center gap-1 rounded-full bg-card/95 p-1.5 pl-3 text-card-foreground shadow-lg ring-1 ring-border backdrop-blur-sm transition hover:bg-card hover:shadow-xl"
    >
      <ClockIcon className="h-4 w-4 text-muted-foreground" />
      {open || preview.length === 0 ? (
        <span className="px-2 text-sm font-semibold">Timeline</span>
      ) : (
        preview.map(({ key, clock, current, final = false }) => {
          // An ended game's board has the clock of a phase that never ran.
          const season = final ? 'Winter' : seasonName(clock);
          return (
            <div
              key={key}
              className={`flex h-7 w-10 items-center justify-center rounded ring-1 ${SEASON_BG[season]} ${
                current ? 'ring-2 ring-foreground' : 'ring-border'
              }`}
            >
              <span className="text-[9px] font-semibold tracking-wider text-foreground">
                {final ? 'END' : `${SEASON_LABEL[season]} ${String(clock.year).slice(-2)}`}
              </span>
            </div>
          );
        })
      )}
      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-accent text-foreground">
        {open ? <ChevronsDown className="h-4 w-4" /> : <ChevronsUp className="h-4 w-4" />}
      </span>
    </button>
  );
}
