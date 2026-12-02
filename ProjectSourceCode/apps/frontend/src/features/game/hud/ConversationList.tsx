import type { Message, Player } from '@diplomacy/contracts';

import { POWER_COLORS } from '../../map/powers';
import { useLatestMessage } from '../chat/queries';
import { conversationKey } from '../chat/unread';

export function playerName(player: Player): string {
  return displayName(player.username, player.power);
}

export function displayName(username: string | null, power: string | null): string {
  const name = username ?? 'AI';
  return power ? `${name} (${power.charAt(0).toUpperCase()}${power.slice(1)})` : name;
}

type RowProps = {
  gameId: string;
  participantId: string | null;
  myPlayerId: string | undefined;
  label: string;
  detail: string;
  color: string;
  initials: string;
  unread: number;
  onClick: () => void;
};

function ConversationRow({
  gameId,
  participantId,
  myPlayerId,
  label,
  detail,
  color,
  initials,
  unread,
  onClick,
}: RowProps) {
  const latest = useLatestMessage(gameId, participantId);
  const subtitle = latest ? previewText(latest, myPlayerId, participantId === null) : detail;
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

type Props = {
  gameId: string;
  players: Player[];
  myPlayerId: string | undefined;
  unread: Record<string, number>;
  onSelect: (participantId: string | null) => void;
};

export function ConversationList({ gameId, players, myPlayerId, unread, onSelect }: Props) {
  const others = players.filter((player) => player.id !== myPlayerId);

  return (
    <div className="flex flex-col overflow-y-auto py-2">
      <ConversationRow
        gameId={gameId}
        participantId={null}
        myPlayerId={myPlayerId}
        label="Public chat"
        detail="Everyone in the game"
        color={POWER_COLORS.neutral.fill}
        initials="ALL"
        onClick={() => onSelect(null)}
        unread={unread[conversationKey(null)] ?? 0}
      />
      {myPlayerId && (
        <ConversationRow
          gameId={gameId}
          participantId={myPlayerId}
          myPlayerId={myPlayerId}
          label="Notes"
          detail="Only you can see these"
          color={POWER_COLORS.water.fill}
          initials="ME"
          onClick={() => onSelect(myPlayerId)}
          unread={0}
        />
      )}
      {others.map((player) => (
        <ConversationRow
          gameId={gameId}
          participantId={player.id}
          myPlayerId={myPlayerId}
          key={player.id}
          label={playerName(player)}
          detail="No messages yet"
          color={POWER_COLORS[player.power ?? 'neutral'].fill}
          initials={playerName(player).slice(0, 2).toUpperCase()}
          onClick={() => onSelect(player.id)}
          unread={unread[conversationKey(player.id)] ?? 0}
        />
      ))}
    </div>
  );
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
  // the power is in the chat title and preview space is preciously small
  if (message.fromUsername && !isPublic) {
    return message.fromUsername;
  }
  return displayName(message.fromUsername, message.fromPower);
}
