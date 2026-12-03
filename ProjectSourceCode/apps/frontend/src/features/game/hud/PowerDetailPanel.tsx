import type { BoardState, Player, Power } from '@diplomacy/contracts';
import { AFK_LOCK_THRESHOLD } from '@diplomacy/game-types';
import { X } from 'lucide-react';

import { FLAG_URL } from '../../../assets/flags';
import { Button } from '../../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../../components/ui/card';
import { Separator } from '../../../components/ui/separator';
import { locationName, POWER_NAMES } from '../names';

type Props = {
  power: Power;
  player?: Player;
  isViewer: boolean;
  board?: BoardState;
  onClose: () => void;
};

export function PowerDetailPanel({ power, player, isViewer, board, onClose }: Props) {
  const note = player ? absenceNote(player) : null;
  const centers = board
    ? Object.entries(board.supplyCenters)
        .filter(([, owner]) => owner === power)
        .map(([id]) => locationName(id))
        .sort()
    : [];
  const units = board
    ? [
        ...board.units
          .filter((unit) => unit.owner === power)
          .map((unit) => ({ unit, dislodged: false })),
        ...board.dislodged
          .filter(({ unit }) => unit.owner === power)
          .map(({ unit }) => ({ unit, dislodged: true })),
      ]
    : [];

  return (
    <Card className="pointer-events-auto w-72 gap-0 bg-card/95 py-0 shadow-xl backdrop-blur-sm">
      <CardHeader className="flex flex-row items-center gap-3 space-y-0 py-3">
        <img
          src={FLAG_URL[power]}
          alt=""
          draggable={false}
          className="h-8 w-8 shrink-0 rounded ring-1 ring-border shadow-sm"
        />
        <div className="flex flex-1 flex-col">
          <CardTitle className="text-sm font-bold">{POWER_NAMES[power]}</CardTitle>
          <span className="text-xs text-muted-foreground">
            {playedBy(player)}
            {isViewer && ' (you)'}
          </span>
          {note && <span className="text-xs text-amber-700 dark:text-amber-400">{note}</span>}
        </div>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close">
          <X />
        </Button>
      </CardHeader>
      <Separator />
      <CardContent className="flex flex-col gap-3 py-3 text-xs">
        {board ? (
          <>
            <Section title={`Supply centres (${centers.length})`}>
              {centers.length > 0 ? centers.join(', ') : 'None'}
            </Section>
            <Section title={`Units (${units.length})`}>
              {units.length > 0 ? (
                <ul className="flex flex-col gap-0.5">
                  {units.map(({ unit, dislodged }) => (
                    <li key={`${unit.location}${dislodged ? '-dislodged' : ''}`}>
                      {unit.type === 'army' ? 'Army' : 'Fleet'} in {locationName(unit.location)}
                      {dislodged && ' (dislodged)'}
                    </li>
                  ))}
                </ul>
              ) : (
                'None'
              )}
            </Section>
          </>
        ) : (
          <span className="text-muted-foreground italic">No board to show.</span>
        )}
      </CardContent>
    </Card>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="font-semibold text-foreground">{title}</span>
      <div className="text-muted-foreground">{children}</div>
    </div>
  );
}

function absenceNote({ locked, afkCounter }: Player): string | null {
  if (locked) {
    return `Seat locked after ${AFK_LOCK_THRESHOLD} missed phases; units take default orders`;
  }
  if (afkCounter === 0) {
    return null;
  }
  return `Missed ${afkCounter} of ${AFK_LOCK_THRESHOLD} phases before the seat locks`;
}

function playedBy(player: Player | undefined): string {
  if (!player) {
    return 'No player';
  }
  return player.isAi ? 'Played by the computer' : `Played by ${player.username ?? 'a player'}`;
}
