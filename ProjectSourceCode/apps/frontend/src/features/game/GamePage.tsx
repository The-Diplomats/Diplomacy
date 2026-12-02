import { useParams } from 'react-router';

import { LoadingScreen } from '../../components/LoadingScreen';
import { useSession } from '../auth/useSession';
import { GameBoard } from './GameBoard';
import { GameUnavailable } from './GameUnavailable';
import { isGone, isSeated, useGame, useGameExits } from './hooks';
import { GameSocketProvider } from './socket/GameSocketProvider';
import { WaitingRoom } from './waiting-room/WaitingRoom';

export function GamePage() {
  const { id: gameId = '' } = useParams();
  const game = useGame(gameId);
  const exits = useGameExits(gameId);
  const { data: session } = useSession();

  if (game.isPending) {
    return <LoadingScreen label="Loading the game" />;
  }
  // A failed refetch keeps the last data, so a game that has since gone would otherwise linger.
  if (!game.data || isGone(game.error)) {
    return <GameUnavailable error={game.error} onRetry={() => game.refetch()} />;
  }

  const seated = isSeated(game.data, session?.id);
  return (
    <GameSocketProvider key={gameId} gameId={gameId} seated={seated}>
      {game.data.game.status === 'forming' ? (
        <WaitingRoom detail={game.data} seated={seated} viewerId={session?.id} exits={exits} />
      ) : (
        <GameBoard />
      )}
    </GameSocketProvider>
  );
}
