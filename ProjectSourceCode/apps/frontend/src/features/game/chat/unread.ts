import type { Message } from '@diplomacy/contracts';
import { useQueries } from '@tanstack/react-query';
import { useState } from 'react';

import { getDmThread } from '../api';
import { dmThreadQueryKey, useGameMessages, useGamePlayers, useMyPlayer } from './queries';

type ReadMarkers = Record<string, string>;

export function conversationKey(participantId: string | null): string {
  return participantId ?? 'public';
}

/** Unread counts for each conversation and in total
 * activeParticipantId is the conversation currently open (null if public conversation, undefined if no conversation is open)
 */
export function useUnreadCounts(gameId: string, activeParticipantId: string | null | undefined) {
  const { data: players = [] } = useGamePlayers(gameId);
  const myPlayer = useMyPlayer(gameId);
  const { data: publicMessages = [] } = useGameMessages(gameId);
  const others = players.filter((player) => player.id !== myPlayer?.id);

  const dmThreads = useQueries({
    queries: others.map((player) => ({
      queryKey: dmThreadQueryKey(gameId, player.id),
      queryFn: ({ signal }: { signal: AbortSignal }) => getDmThread(gameId, player.id, signal),
    })),
  });

  const [loaded, setLoaded] = useState<{ playerId: string | undefined; markers: ReadMarkers }>({
    playerId: undefined,
    markers: {},
  });
  if (loaded.playerId !== myPlayer?.id) {
    setLoaded({ playerId: myPlayer?.id, markers: myPlayer ? loadReadMarkers(myPlayer.id) : {} });
  }
  const markers = loaded.markers;

  const threads = [
    { participantId: null as string | null, messages: publicMessages },
    ...others.map((player, index) => ({
      participantId: player.id as string | null,
      messages: dmThreads[index]?.data ?? [],
    })),
  ];

  const byConversation: Record<string, number> = {};
  let total = 0;
  for (const { participantId, messages } of threads) {
    const key = conversationKey(participantId);
    const count =
      participantId === activeParticipantId ? 0 : countUnread(messages, markers[key], myPlayer?.id);
    byConversation[key] = count;
    total += count;
  }

  function markRead(participantId: string | null): void {
    const thread = threads.find((t) => t.participantId === participantId);
    const newest = thread?.messages.at(-1)?.createdAt;
    if (!newest || !myPlayer) {
      return;
    }
    const next = { ...markers, [conversationKey(participantId)]: newest };
    setLoaded({ playerId: myPlayer.id, markers: next });
    saveReadMarkers(myPlayer.id, next);
  }

  return { total, byConversation, markRead };
}

function readMarkersKey(playerId: string): string {
  return `chat:readMarkers:${playerId}`;
}

function loadReadMarkers(playerId: string): ReadMarkers {
  try {
    const raw = localStorage.getItem(readMarkersKey(playerId));
    return raw ? (JSON.parse(raw) as ReadMarkers) : {};
  } catch {
    return {};
  }
}

function saveReadMarkers(playerId: string, markers: ReadMarkers): void {
  try {
    localStorage.setItem(readMarkersKey(playerId), JSON.stringify(markers));
  } catch {
    // Don't save
  }
}

function countUnread(
  messages: Message[],
  lastReadAt: string | undefined,
  myPlayerId: string | undefined,
): number {
  return messages.filter(
    (message) =>
      message.fromPlayerId !== myPlayerId &&
      (lastReadAt === undefined || message.createdAt > lastReadAt),
  ).length;
}
