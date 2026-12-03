import type { PhaseHistoryEntry } from '@diplomacy/contracts';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { getPhaseHistory, getResolvedPhase } from '../api';

const PAGE_SIZE = 30;

// Under the game's key, so a resolved phase (which refetches the game) adds itself to the list.
export function phaseHistoryQueryKey(gameId: string) {
  return ['games', gameId, 'history'] as const;
}

export function resolvedPhaseQueryKey(gameId: string, phaseId: string) {
  return ['games', gameId, 'history', phaseId] as const;
}

/** The game's resolved phases, oldest first; earlier ones load a page at a time. */
export function usePhaseHistory(gameId: string, enabled: boolean) {
  const query = useInfiniteQuery({
    queryKey: phaseHistoryQueryKey(gameId),
    queryFn: ({ pageParam, signal }) =>
      getPhaseHistory(gameId, { limit: PAGE_SIZE, cursor: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    enabled,
  });
  const phases = useMemo<PhaseHistoryEntry[]>(
    () => [...(query.data?.pages.flatMap((page) => page.phases) ?? [])].reverse(),
    [query.data],
  );
  const { refetch } = query;
  return {
    phases,
    // Only when nothing loaded: a failed page further back leaves "Load earlier" to try again.
    failed: query.isError && query.data === undefined,
    retry: () => void refetch(),
    hasEarlier: query.hasNextPage,
    loadEarlier: query.fetchNextPage,
    loadingEarlier: query.isFetchingNextPage,
  };
}

/**
 * A past phase as it was played. A resolved phase never changes, so it's fetched once: `static`
 * keeps even a refresh of the whole game from fetching it again.
 */
export function useResolvedPhase(gameId: string, phaseId: string | null) {
  return useQuery({
    queryKey: resolvedPhaseQueryKey(gameId, phaseId ?? ''),
    queryFn: ({ signal }) => getResolvedPhase(gameId, phaseId ?? '', signal),
    enabled: phaseId !== null,
    staleTime: 'static',
  });
}
