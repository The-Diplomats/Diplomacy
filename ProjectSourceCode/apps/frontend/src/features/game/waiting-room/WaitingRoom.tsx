import type { GameDetail } from '@diplomacy/contracts';
import { ArrowLeft, Lock } from 'lucide-react';
import { Link } from 'react-router';

import { Themed } from '../../../components/Themed';
import { Card } from '../../../components/ui/card';
import { Separator } from '../../../components/ui/separator';
import { useBlurredBackdrop } from '../../map/backdrop';
import type { ExitAction } from '../hooks';
import { InviteBox } from './InviteBox';
import { Roster } from './Roster';
import { WaitingRoomActions } from './WaitingRoomActions';

type Props = {
  detail: GameDetail;
  seated: boolean;
  viewerId: string | undefined;
  exits: { leave: ExitAction; cancel: ExitAction };
};

export function WaitingRoom({ detail, seated, viewerId, exits }: Props) {
  useBlurredBackdrop();
  const { game, players } = detail;

  return (
    <Themed className="pointer-events-none fixed inset-0 z-10 flex items-center justify-center p-4">
      <Card className="pointer-events-auto flex max-h-full w-full max-w-md flex-col gap-4 overflow-auto bg-card/95 p-6 shadow-xl backdrop-blur-sm">
        <Link
          to="/lobby"
          className="inline-flex items-center gap-1 self-start text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Lobby
        </Link>

        <div className="flex flex-col gap-1">
          <h1 className="flex items-center gap-1.5 text-lg font-bold text-foreground">
            {game.private && <Lock className="h-4 w-4" role="img" aria-label="Private" />}
            {game.name}
          </h1>
          <p className="text-sm text-muted-foreground">
            Waiting for players · {game.playerCount}/{game.maxPlayers}
          </p>
        </div>

        <Roster
          players={players}
          maxPlayers={game.maxPlayers}
          creatorId={game.createdByUserId}
          viewerId={viewerId}
        />

        {seated && <InviteBox game={game} />}

        <Separator />

        <WaitingRoomActions detail={detail} seated={seated} viewerId={viewerId} exits={exits} />
      </Card>
    </Themed>
  );
}
