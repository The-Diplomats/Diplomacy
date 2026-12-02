import type { Player } from '@diplomacy/contracts';

import { Badge } from '../../../components/ui/badge';

type Props = {
  players: Player[];
  maxPlayers: number;
  creatorId: string | null;
  viewerId: string | undefined;
};

export function Roster({ players, maxPlayers, creatorId, viewerId }: Props) {
  const openSeats = Math.max(0, maxPlayers - players.length);

  return (
    <ul aria-label="Players" className="flex flex-col gap-1.5">
      {players.map((player) => {
        const name = player.username ?? 'Player';
        return (
          <li
            key={player.id}
            className="flex items-center gap-2.5 rounded-md bg-muted/60 px-3 py-2 text-sm"
          >
            <span
              aria-hidden
              className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-foreground"
            >
              {name.slice(0, 2).toUpperCase()}
            </span>
            <span className="font-medium text-foreground">{name}</span>
            <span className="ml-auto flex gap-1.5">
              {player.userId === creatorId && <Badge variant="secondary">Creator</Badge>}
              {player.userId === viewerId && <Badge>You</Badge>}
            </span>
          </li>
        );
      })}
      {Array.from({ length: openSeats }, (_, index) => (
        <li
          key={`open-${index}`}
          className="rounded-md border border-dashed border-border px-3 py-2 text-sm text-muted-foreground"
        >
          Open seat
        </li>
      ))}
    </ul>
  );
}
