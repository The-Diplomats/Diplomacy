import { useEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router';

import { useSession } from '../auth/useSession';
import { JoinLinkCard } from '../lobby/JoinLinkCard';
import { isSeated, useGame, useJoinWaitingGame } from './hooks';

/** A public game's invite link: joins on open, then lands in the game. */
export function JoinGameLinkPage() {
  const { id: gameId = '' } = useParams();
  const navigate = useNavigate();
  const { data: session } = useSession();
  const game = useGame(gameId);
  const join = useJoinWaitingGame(gameId);
  const { mutate } = join;
  const seated = game.data ? isSeated(game.data, session?.id) : false;
  // Strict Mode runs effects twice in dev; one join is enough.
  const sentFor = useRef<string | null>(null);

  // Seated players, the creator included, go straight in: joining again would be refused.
  useEffect(() => {
    if (!game.data) {
      return;
    }
    if (seated) {
      navigate(`/game/${gameId}`, { replace: true });
      return;
    }
    if (sentFor.current === gameId) {
      return;
    }
    sentFor.current = gameId;
    mutate();
  }, [game.data, gameId, mutate, navigate, seated]);

  return (
    <JoinLinkCard
      error={game.error ?? join.error}
      onRetry={() => (game.error ? game.refetch() : mutate())}
    />
  );
}
