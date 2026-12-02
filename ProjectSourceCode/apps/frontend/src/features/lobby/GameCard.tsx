import type { Game } from '@diplomacy/contracts';
import { Lock, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';

import { problemMessage } from '../../api/errors';
import mapThumbnail from '../../assets/map-thumbnail.webp';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardTitle } from '../../components/ui/card';
import { Separator } from '../../components/ui/separator';
import { phaseLabel, timeLeft } from '../../lib/phase-format';
import { useJoinGame } from './hooks';

const STATUS_LABEL: Record<Game['status'], string> = {
  forming: 'Waiting for players',
  active: 'In progress',
  finished: 'Finished',
  abandoned: 'Abandoned',
};

const NO_PHASE_TEXT: Record<Game['status'], string> = {
  forming: 'Not started yet',
  active: 'Between phases',
  finished: 'Game over',
  abandoned: 'Game over',
};

type Props = {
  game: Game;
  now: number;
  /** Open games aren't the player's yet: the card offers Join instead of linking into the game. */
  joinable?: boolean;
};

export function GameCard({ game, now, joinable = false }: Props) {
  const body = (
    <Card
      size="sm"
      className="flex-row gap-0 overflow-hidden bg-card/95 p-0 shadow-lg backdrop-blur-sm transition hover:-translate-y-0.5 hover:shadow-xl"
    >
      <div className="w-52 shrink-0 self-stretch bg-muted">
        <img src={mapThumbnail} alt="" className="h-full w-full object-cover object-center" />
      </div>

      <div className="flex flex-1 flex-col gap-3 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <CardTitle className="flex items-center gap-1.5 text-base font-bold">
              {game.private && <Lock className="h-3.5 w-3.5" role="img" aria-label="Private" />}
              {game.name}
            </CardTitle>

            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Users className="h-3.5 w-3.5" />
              <span>
                {game.playerCount}/{game.maxPlayers} players
              </span>
            </div>
          </div>

          <Badge variant={game.status === 'active' ? 'default' : 'secondary'}>
            {STATUS_LABEL[game.status]}
          </Badge>
        </div>

        <Separator />

        <div className="flex items-center justify-between gap-3">
          <CardFooterText game={game} now={now} />
          {joinable && <JoinButton game={game} />}
        </div>
      </div>
    </Card>
  );

  if (joinable) {
    return body;
  }
  return (
    <Link
      to={`/game/${game.id}`}
      className="block rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      {body}
    </Link>
  );
}

function CardFooterText({ game, now }: { game: Game; now: number }): ReactNode {
  if (!game.currentPhase) {
    return <span className="text-xs text-muted-foreground">{NO_PHASE_TEXT[game.status]}</span>;
  }
  return (
    <>
      <span className="text-xs text-muted-foreground">{phaseLabel(game.currentPhase)}</span>
      <span className="font-mono text-xs font-semibold text-foreground">
        {timeLeft(game.currentPhase.deadlineAt, now)}
      </span>
    </>
  );
}

// A failed join refreshes the list, which can remove this card, so the reason goes in a toast.
function JoinButton({ game }: { game: Game }) {
  const navigate = useNavigate();
  const join = useJoinGame();
  return (
    <Button
      size="sm"
      aria-label={`Join ${game.name}`}
      disabled={join.isPending}
      onClick={() =>
        join.mutate(game.id, {
          onSuccess: () => navigate(`/game/${game.id}`),
          onError: (error) =>
            toast.error(`Couldn't join ${game.name}`, {
              description: problemMessage(error),
            }),
        })
      }
    >
      Join
    </Button>
  );
}
