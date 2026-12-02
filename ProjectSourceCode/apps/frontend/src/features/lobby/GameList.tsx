import { Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';

import { problemMessage } from '../../api/errors';
import { Alert, AlertDescription } from '../../components/ui/alert';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Skeleton } from '../../components/ui/skeleton';
import { MINUTE } from '../../lib/time';
import { useNow } from '../../lib/use-now';
import { GameCard } from './GameCard';
import { type LobbyScope, type LobbyState, useGameList, useJoinGame } from './hooks';

const EMPTY_COPY: Record<LobbyScope | 'ended', { title: string; body: string }> = {
  mine: { title: 'No games yet', body: 'Create a game and invite your diplomats.' },
  open: { title: 'No open games right now', body: 'Start one and others can join it here.' },
  ended: { title: 'No finished games yet', body: 'Games you finish show up here.' },
};

type Props = {
  scope: LobbyScope;
  state: LobbyState;
  emptyAction?: ReactNode;
};

export function GameList({ scope, state, emptyAction }: Props) {
  const list = useGameList(scope, state);
  const now = useNow(MINUTE);
  const navigate = useNavigate();
  // Owned here, not by a card: a list refresh can drop a card while its join is still pending.
  const join = useJoinGame();

  if (list.isPending) {
    return (
      <div
        className="flex flex-col gap-4"
        role="status"
        aria-busy="true"
        aria-label="Loading games"
      >
        <Skeleton className="h-32 rounded-xl" />
        <Skeleton className="h-32 rounded-xl" />
      </div>
    );
  }
  if (!list.data) {
    return <ListError error={list.error} onRetry={() => list.refetch()} />;
  }

  const games = list.data.pages.flatMap((page) => page.games);
  if (games.length === 0 && !list.isError) {
    return <EmptyState scope={scope} state={state} action={emptyAction} />;
  }
  return (
    <div className="flex flex-col gap-4">
      {games.map((game) => (
        <GameCard
          key={game.id}
          game={game}
          now={now}
          onJoin={
            scope === 'open'
              ? () => join.mutate(game, { onSuccess: () => navigate(`/game/${game.id}`) })
              : undefined
          }
          joinDisabled={join.isPending}
        />
      ))}
      {list.isError && (
        <ListError
          error={list.error}
          onRetry={() => (list.isFetchNextPageError ? list.fetchNextPage() : list.refetch())}
        />
      )}
      {list.hasNextPage && !list.isFetchNextPageError && (
        <Button
          variant="outline"
          className="self-center bg-card/95"
          disabled={list.isFetchingNextPage}
          onClick={() => list.fetchNextPage()}
        >
          {list.isFetchingNextPage ? 'Loading…' : 'Load more'}
        </Button>
      )}
    </div>
  );
}

function ListError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <Alert variant="destructive" className="bg-card/95">
      <AlertDescription className="flex items-center justify-between gap-3 text-destructive">
        <span>{problemMessage(error)}</span>
        <Button size="sm" variant="outline" onClick={onRetry}>
          Try again
        </Button>
      </AlertDescription>
    </Alert>
  );
}

function EmptyState({
  scope,
  state,
  action,
}: {
  scope: LobbyScope;
  state: LobbyState;
  action?: ReactNode;
}) {
  const copy = EMPTY_COPY[state === 'ended' ? 'ended' : scope];
  return (
    <Card className="flex flex-col items-center gap-3 bg-card/95 p-10 text-center shadow-lg backdrop-blur-sm">
      <Users className="h-8 w-8 text-muted-foreground" />

      <div className="flex flex-col gap-1">
        <div className="text-base font-semibold text-foreground">{copy.title}</div>
        <div className="text-sm text-muted-foreground">{copy.body}</div>
      </div>

      {state === 'ongoing' && action}
    </Card>
  );
}
