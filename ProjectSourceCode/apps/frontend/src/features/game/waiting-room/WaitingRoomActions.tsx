import type { GameDetail } from '@diplomacy/contracts';
import { useId } from 'react';
import { useNavigate } from 'react-router';

import { problemMessage } from '../../../api/errors';
import { Button } from '../../../components/ui/button';
import { useCancelGame, useJoinWaitingGame, useLeaveGame, useStartGame } from '../hooks';
import { ConfirmButton } from './ConfirmButton';

type Props = {
  detail: GameDetail;
  seated: boolean;
  viewerId: string | undefined;
};

export function WaitingRoomActions({ detail, seated, viewerId }: Props) {
  const { game, players } = detail;
  const needed = Math.max(0, game.minPlayers - game.playerCount);
  const creatorName = players.find((player) => player.userId === game.createdByUserId)?.username;

  if (!seated) {
    return <JoinAction gameId={game.id} />;
  }
  if (game.createdByUserId === viewerId) {
    return <CreatorActions gameId={game.id} needed={needed} />;
  }
  return (
    <div className="flex items-center justify-between gap-3">
      <p className="text-sm text-muted-foreground">
        {needed > 0
          ? `Needs ${morePlayers(needed)} before ${creatorName ?? 'the creator'} can start.`
          : `Waiting for ${creatorName ?? 'the creator'} to start.`}
      </p>
      <LeaveAction gameId={game.id} />
    </div>
  );
}

function JoinAction({ gameId }: { gameId: string }) {
  const join = useJoinWaitingGame(gameId);
  return (
    <div className="flex flex-col items-end gap-2">
      {join.error && (
        <p role="alert" className="text-sm text-destructive">
          {problemMessage(join.error)}
        </p>
      )}
      <Button disabled={join.isPending} onClick={() => join.mutate()}>
        {join.isPending ? 'Joining…' : 'Join game'}
      </Button>
    </div>
  );
}

function CreatorActions({ gameId, needed }: { gameId: string; needed: number }) {
  const start = useStartGame(gameId);
  const cancel = useCancelGame(gameId);
  const backToLobby = useBackToLobby();
  const hintId = useId();
  return (
    <div className="flex flex-col gap-2">
      {start.error && (
        <p role="alert" className="text-sm text-destructive">
          {problemMessage(start.error)}
        </p>
      )}
      <div className="flex items-center justify-between gap-3">
        <ConfirmButton
          label="Cancel game"
          title="Cancel this game?"
          description="The game and its chat are deleted for everyone."
          confirmLabel="Cancel game"
          dismissLabel="Keep game"
          pending={cancel.isPending}
          error={cancel.error}
          onConfirm={() => cancel.mutate(undefined, { onSuccess: backToLobby })}
          onReset={cancel.reset}
        />
        <div className="flex items-center gap-3">
          <span id={hintId} className="text-sm text-muted-foreground">
            {needed > 0 ? `Needs ${morePlayers(needed)}` : 'AI plays the open seats'}
          </span>
          <Button
            aria-describedby={hintId}
            disabled={needed > 0 || start.isPending}
            onClick={() => start.mutate()}
          >
            {start.isPending ? 'Starting…' : 'Start game'}
          </Button>
        </div>
      </div>
    </div>
  );
}

function LeaveAction({ gameId }: { gameId: string }) {
  const leave = useLeaveGame(gameId);
  const backToLobby = useBackToLobby();
  return (
    <ConfirmButton
      label="Leave"
      title="Leave this game?"
      description="Your seat opens up again and the messages you sent are deleted."
      confirmLabel="Leave game"
      dismissLabel="Stay"
      pending={leave.isPending}
      error={leave.error}
      onConfirm={() => leave.mutate(undefined, { onSuccess: backToLobby })}
      onReset={leave.reset}
    />
  );
}

// Given to `mutate`, so it only runs while this page is up; once it's gone, the player is elsewhere.
function useBackToLobby() {
  const navigate = useNavigate();
  return () => navigate('/lobby', { replace: true });
}

function morePlayers(count: number): string {
  return `${count} more player${count === 1 ? '' : 's'}`;
}
