import type { Message, Player } from '@diplomacy/contracts';

import { POWER_COLORS } from '../../map/powers';
import { useLatestMessages } from '../chat/latest';
import { conversationKey } from '../chat/unread';

type Conversation = {
  participantId: string | null;
  label: string;
  detail: string;
  color: string;
  initials: string;
  unread: number;
};

type Props = {
  gameId: string;
  players: Player[];
  myPlayerId: string | undefined;
  unread: Record<string, number>;
  onSelect: (participantId: string | null) => void;
};

export function ConversationList({ gameId, players, myPlayerId, unread, onSelect }: Props) {
  const conversations = buildConversations(players, myPlayerId, unread);
  const latest = useLatestMessages(
    gameId,
    conversations.flatMap((conversation) =>
      conversation.participantId === null ? [] : [conversation.participantId],
    ),
  );

  return (
    <div className="flex flex-col overflow-y-auto py-2">
      {newestFirst(conversations, latest).map((conversation) => {
        const key = conversationKey(conversation.participantId);
        const newest = latest[key];
        const isPublic = conversation.participantId === null;
        return (
          <ConversationRow
            key={key}
            label={conversation.label}
            subtitle={newest ? previewText(newest, myPlayerId, isPublic) : conversation.detail}
            color={conversation.color}
            initials={conversation.initials}
            unread={conversation.unread}
            onClick={() => onSelect(conversation.participantId)}
          />
        );
      })}
    </div>
  );
}

export function playerName(player: Player): string {
  return displayName(player.username, player.power);
}

export function displayName(username: string | null, power: string | null): string {
  const name = username ?? 'AI';
  return power ? `${name} (${power.charAt(0).toUpperCase()}${power.slice(1)})` : name;
}

type RowProps = {
  label: string;
  subtitle: string;
  color: string;
  initials: string;
  unread: number;
  onClick: () => void;
};

function ConversationRow({ label, subtitle, color, initials, unread, onClick }: RowProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-muted/60"
    >
      <div
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold text-white"
        style={{ backgroundColor: color }}
      >
        {initials}
      </div>
      <div className="flex min-w-0 flex-col">
        <span className="truncate text-sm font-medium text-foreground">{label}</span>
        <span className="truncate text-xs text-muted-foreground">{subtitle}</span>
      </div>
      {unread > 0 && (
        <span className="ml-auto rounded-full bg-red-300 px-1.5 text-[10px] font-semibold text-red-700 dark:bg-red-950 dark:text-red-300">
          {unread > 9 ? '9+' : unread}
        </span>
      )}
    </button>
  );
}

function buildConversations(
  players: Player[],
  myPlayerId: string | undefined,
  unread: Record<string, number>,
): Conversation[] {
  const conversations: Conversation[] = [
    {
      participantId: null,
      label: 'Public chat',
      detail: 'Everyone in the game',
      color: POWER_COLORS.neutral.fill,
      initials: 'ALL',
      unread: unread[conversationKey(null)] ?? 0,
    },
  ];
  for (const player of players) {
    if (player.id === myPlayerId) {
      conversations.push({
        participantId: player.id,
        label: 'Notes',
        detail: 'Only you can see these',
        color: POWER_COLORS[player.power ?? 'water'].fill,
        initials: 'ME',
        unread: 0,
      });
    } else {
      conversations.push({
        participantId: player.id,
        label: playerName(player),
        detail: 'No messages yet',
        color: POWER_COLORS[player.power ?? 'neutral'].fill,
        initials: playerName(player).slice(0, 2).toUpperCase(),
        unread: unread[conversationKey(player.id)] ?? 0,
      });
    }
  }
  return conversations;
}

function newestFirst(
  conversations: Conversation[],
  latest: Record<string, Message | undefined>,
): Conversation[] {
  return [...conversations].sort((first, second) => {
    const firstAt = latest[conversationKey(first.participantId)]?.createdAt ?? '';
    const secondAt = latest[conversationKey(second.participantId)]?.createdAt ?? '';
    if (firstAt === secondAt) {
      return 0;
    }
    return firstAt > secondAt ? -1 : 1;
  });
}

function previewText(message: Message, myPlayerId: string | undefined, isPublic: boolean): string {
  const firstLine = message.text.split('\n')[0] ?? '';
  return `${previewSender(message, myPlayerId, isPublic)}: ${firstLine}`;
}

function previewSender(
  message: Message,
  myPlayerId: string | undefined,
  isPublic: boolean,
): string {
  if (message.fromPlayerId === myPlayerId) {
    return 'You';
  }
  // Power is not needed in the chat preview of a private message with a human player because
  // the power is in the chat title and preview space is small
  if (message.fromUsername && !isPublic) {
    return message.fromUsername;
  }
  return displayName(message.fromUsername, message.fromPower);
}
