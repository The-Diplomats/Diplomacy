import type { Message } from '@diplomacy/contracts';
import { useQueries } from '@tanstack/react-query';

import { getDmThread } from '../api';
import { dmThreadQueryKey, useGameMessages } from './queries';
import { conversationKey } from './unread';

export function useLatestMessages(
  gameId: string,
  participantIds: readonly string[],
): Record<string, Message | undefined> {
  const { data: publicMessages } = useGameMessages(gameId);
  const dmThreads = useQueries({
    queries: participantIds.map((participantId) => ({
      queryKey: dmThreadQueryKey(gameId, participantId),
      queryFn: ({ signal }: { signal: AbortSignal }) => getDmThread(gameId, participantId, signal),
    })),
  });

  const latest: Record<string, Message | undefined> = {
    [conversationKey(null)]: publicMessages?.at(-1),
  };
  participantIds.forEach((participantId, index) => {
    latest[conversationKey(participantId)] = dmThreads[index]?.data?.at(-1);
  });
  return latest;
}
