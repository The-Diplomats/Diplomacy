import type { BoardState } from '@diplomacy/contracts';
import { Flower2, Footprints, Hammer, Leaf, Snowflake, Swords, Timer } from 'lucide-react';

import { phaseParts, timeLeft } from '../../../lib/phase-format';
import { useNow } from '../../../lib/use-now';

const PHASE_ICONS = { movement: Swords, retreat: Footprints, build: Hammer };

type Props = {
  board?: BoardState;
  deadlineAt?: string;
};

export function PhaseBadge({ board, deadlineAt }: Props) {
  if (!board) {
    return null;
  }
  const { when, phase } = phaseParts(board);
  const SeasonIcon =
    board.phaseType === 'build' ? Snowflake : board.season === 'spring' ? Flower2 : Leaf;
  const PhaseIcon = PHASE_ICONS[board.phaseType];
  return (
    <div className="pointer-events-auto flex items-stretch gap-1.5">
      <Chip>
        <SeasonIcon className="h-3.5 w-3.5 text-muted-foreground" />
        <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
          {when}
        </span>
      </Chip>
      <Chip>
        <PhaseIcon className="h-3.5 w-3.5 text-card-foreground" />
        <span className="text-xs font-bold text-card-foreground">{phase}</span>
      </Chip>
      {deadlineAt && <Deadline at={deadlineAt} />}
    </div>
  );
}

function Deadline({ at }: { at: string }) {
  const now = useNow(10_000);
  return (
    <div className="flex h-9 items-center gap-1.5 rounded-full bg-foreground px-3 text-background shadow-lg backdrop-blur-sm">
      <Timer className="h-3.5 w-3.5 text-background/80" />
      <span className="text-[10px] tracking-wider text-background/60 uppercase">Deadline</span>
      <span className="font-mono text-sm font-bold tabular-nums">{timeLeft(at, now)}</span>
    </div>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-9 items-center gap-1.5 rounded-full bg-card/95 px-3 shadow-lg ring-1 ring-border backdrop-blur-sm">
      {children}
    </div>
  );
}
