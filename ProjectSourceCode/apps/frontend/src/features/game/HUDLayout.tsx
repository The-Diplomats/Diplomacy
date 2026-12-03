import { AFK_LOCK_THRESHOLD } from '@diplomacy/game-types';
import { useCallback, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';

import { Themed } from '../../components/Themed';
import { phaseLabel } from '../../lib/phase-format';
import { useSession } from '../auth/useSession';
import { useTilt } from '../map/hooks/useTilt';
import { useZoomPan } from '../map/hooks/useZoomPan';
import { MapCanvas } from '../map/MapCanvas';
import type { Power } from '../map/powers';
import { useLiveChat } from './chat/live';
import { useUnreadCounts } from './chat/unread';
import { useCurrentPhase, useGame } from './hooks';
import { createHoverStore } from './hover';
import { AppsDrawer } from './hud/AppsDrawer';
import { ChatDrawer } from './hud/ChatDrawer';
import { ChatToggle } from './hud/ChatToggle';
import { GameEndedDialog } from './hud/GameEndedDialog';
import { GamePanel } from './hud/GamePanel';
import { PhaseBadge } from './hud/PhaseBadge';
import { PhaseTimelineDrawer } from './hud/PhaseTimelineDrawer';
import { PhaseTimelineTrigger } from './hud/PhaseTimelineTrigger';
import { PowerDetailPanel } from './hud/PowerDetailPanel';
import { PowersPanel } from './hud/PowersPanel';
import { ProvinceInfoPill } from './hud/ProvinceInfoPill';
import { ProvincePopover } from './hud/ProvincePopover';
import { UserMenu } from './hud/UserMenu';
import { YourPowerBadge } from './hud/YourPowerBadge';
import { ZoomControls } from './hud/ZoomControls';
import { HUDSlot } from './HUDSlot';
import { useLiveGame } from './live-game';
import { OrderActions } from './orders/OrderActions';
import { PickPrompt } from './orders/PickPrompt';
import { useOrderPicking } from './orders/use-order-picking';
import { useOrders } from './orders/use-orders';
import { ReadyBar } from './ready/ReadyBar';
import { useReadiness } from './ready/use-readiness';
import { useBoardView } from './timeline/use-board-view';

type PlayablePower = Exclude<Power, 'neutral' | 'water'>;

export function HUDLayout() {
  const { id: gameId = '' } = useParams();
  const { data: session } = useSession();
  const { data: detail } = useGame(gameId);
  const status = detail?.game.status;
  const active = status === 'active';
  const phase = useCurrentPhase(gameId, active);
  const mySeat = detail?.players.find((player) => player.userId === session?.id);
  // A locked seat plays default orders and the server refuses its writes, so it gives no orders.
  const actingPhase = active && !mySeat?.locked ? phase.data : undefined;
  const phaseId = actingPhase?.id;
  const orders = useOrders(gameId, phaseId);

  const [activePower, setActivePower] = useState<PlayablePower | null>(null);
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [gamePanelExpanded, setGamePanelExpanded] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatView, setChatView] = useState<'thread' | 'list'>('list');
  const [participantId, setParticipantId] = useState<string | null>(null);
  const [hover] = useState(createHoverStore);
  const [selectedProvince, setSelectedProvince] = useState<{
    id: string;
    x: number;
    y: number;
  } | null>(null);
  const lastClickRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  // The conversation open on screen right now, if there is one.
  const activeParticipantId = chatOpen && chatView === 'thread' ? participantId : undefined;
  useLiveChat(gameId);
  const live = useLiveGame(gameId);
  const { total, byConversation, markRead } = useUnreadCounts(gameId, activeParticipantId);
  const zoomPan = useZoomPan({ wheel: true, keyboard: true });
  const tilt = useTilt({ keyboard: true });
  const picking = useOrderPicking(orders, phaseId);
  const readiness = useReadiness(gameId, actingPhase);
  const boardView = useBoardView({
    gameId,
    detail,
    current: active ? phase.data : undefined,
    viewerPower: mySeat?.power,
    myOrders: orders.orders,
  });

  const { click: pickTarget, start: startPick } = picking;
  const selectProvince = useCallback(
    (id: string) => {
      if (!pickTarget(id)) {
        setSelectedProvince({ id, ...lastClickRef.current });
      }
    },
    [pickTarget],
  );

  const { board, viewingPast } = boardView;
  const viewerPower = mySeat?.power;
  const graceActive = readiness.status?.graceActive ?? false;
  const timelinePreview = [
    ...boardView.history.phases.slice(boardView.now ? -2 : -3).map((entry) => ({
      key: entry.id,
      clock: entry,
      current: boardView.viewedPhaseId === entry.id,
    })),
    ...(boardView.now
      ? [
          {
            key: 'now',
            clock: boardView.now.clock,
            current: !viewingPast,
            final: boardView.now.ended,
          },
        ]
      : []),
  ];

  function viewPhase(phaseId: string | null) {
    startPick(null);
    setSelectedProvince(null);
    boardView.view(phaseId);
  }

  function leaveConversation() {
    if (activeParticipantId !== undefined) {
      markRead(activeParticipantId);
    }
  }

  function toggleChat() {
    leaveConversation();
    setChatView('list');
    setChatOpen(!chatOpen);
  }

  function closeChat() {
    leaveConversation();
    setChatOpen(false);
  }

  function showConversationList() {
    leaveConversation();
    setChatView('list');
  }

  function openConversation(id: string | null) {
    setParticipantId(id);
    setChatView('thread');
  }

  return (
    <div className="fixed inset-0 flex items-center justify-center overflow-hidden bg-black">
      <div
        className="relative"
        style={{
          aspectRatio: '2120 / 1427',
          width: 'min(100vw, calc(100vh * 2120 / 1427))',
          height: 'min(100vh, calc(100vw * 1427 / 2120))',
        }}
        onMouseDown={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          lastClickRef.current = {
            x: event.clientX - rect.left,
            y: event.clientY - rect.top,
          };
        }}
      >
        <MapCanvas
          zoomPan={zoomPan}
          tilt={tilt}
          board={board}
          selectedProvinceId={selectedProvince?.id ?? null}
          onSelectProvince={selectProvince}
          onHoverProvince={hover.set}
          orders={boardView.drawnOrders}
          targets={viewingPast ? undefined : picking.targets}
        />
        <Themed className="absolute inset-0 pointer-events-none">
          <HUDSlot position="top-right">
            <div className="flex flex-row items-center gap-3">
              {viewerPower && board && (
                <YourPowerBadge power={viewerPower} onClick={() => setActivePower(viewerPower)} />
              )}
              <PhaseBadge
                board={boardView.showingFinalBoard ? undefined : board}
                deadlineAt={
                  graceActive || viewingPast || !active ? undefined : phase.data?.deadlineAt
                }
              />
              <AppsDrawer />
              <UserMenu />
            </div>
          </HUDSlot>

          <HUDSlot position="top-center">
            {viewingPast && (
              <div className="pointer-events-auto flex items-center gap-3 rounded-full bg-card/95 px-4 py-2 text-sm shadow-lg ring-1 ring-border backdrop-blur-sm">
                <span className="font-semibold text-card-foreground">
                  {boardView.viewedClock
                    ? `Viewing ${phaseLabel(boardView.viewedClock)}`
                    : boardView.viewFailed
                      ? "Couldn't load that phase."
                      : 'Loading that phase…'}
                </span>
                {boardView.viewFailed && (
                  <button
                    type="button"
                    onClick={boardView.retryView}
                    className="font-medium underline underline-offset-2"
                  >
                    Retry
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => viewPhase(null)}
                  className="font-medium underline underline-offset-2"
                >
                  Back to {active ? 'the current phase' : 'the final board'}
                </button>
              </div>
            )}
            {(status === 'finished' || status === 'abandoned') && (
              <div className="pointer-events-auto flex items-center gap-3 rounded-full bg-card/95 px-4 py-2 text-sm shadow-lg ring-1 ring-border backdrop-blur-sm">
                <span className="font-semibold text-card-foreground">
                  {status === 'finished' ? 'This game is over.' : 'This game was abandoned.'}
                </span>
                <Link to="/lobby" className="font-medium underline underline-offset-2">
                  Back to the lobby
                </Link>
              </div>
            )}
            {phase.isError && (
              <div className="pointer-events-auto flex items-center gap-3 rounded-full bg-card/95 px-4 py-2 text-sm shadow-lg ring-1 ring-border backdrop-blur-sm">
                <span className="font-semibold text-card-foreground">Couldn't load the board.</span>
                <button
                  type="button"
                  onClick={() => void phase.refetch()}
                  className="font-medium underline underline-offset-2"
                >
                  Retry
                </button>
              </div>
            )}
            {active && mySeat?.locked && (
              <div className="pointer-events-auto max-w-[min(90vw,560px)] rounded-xl bg-card/95 px-4 py-2 text-sm shadow-lg ring-1 ring-border backdrop-blur-sm">
                <span className="font-semibold text-card-foreground">Your seat is locked.</span>{' '}
                <span className="text-muted-foreground">
                  You missed {AFK_LOCK_THRESHOLD} phases in a row, so your units take default
                  orders.
                </span>
              </div>
            )}
            {picking.pick && (
              <PickPrompt
                pick={picking.pick}
                choices={picking.choices}
                board={board}
                legal={orders.legal}
                onOrder={picking.finish}
                onCancel={() => startPick(null)}
              />
            )}
          </HUDSlot>

          {!mySeat?.locked && !viewingPast && (
            <HUDSlot position="left">
              <GamePanel
                expanded={gamePanelExpanded}
                onToggle={() => setGamePanelExpanded(!gamePanelExpanded)}
                entry={orders}
                board={board}
              />
            </HUDSlot>
          )}

          {timelineOpen && (
            <PhaseTimelineDrawer
              phases={boardView.history.phases}
              now={boardView.now}
              selectedId={boardView.viewedPhaseId}
              onSelect={viewPhase}
              hasEarlier={boardView.history.hasEarlier}
              loadingEarlier={boardView.history.loadingEarlier}
              onLoadEarlier={() => void boardView.history.loadEarlier()}
              failed={boardView.history.failed}
              onRetry={boardView.history.retry}
            />
          )}

          <HUDSlot
            position="bottom-left"
            className={`transition-transform duration-200 ease-out ${
              timelineOpen ? '-translate-y-2 translate-x-2' : ''
            }`}
          >
            {activePower && (
              <PowerDetailPanel
                power={activePower}
                player={detail?.players.find((player) => player.power === activePower)}
                isViewer={viewerPower === activePower}
                board={board}
                onClose={() => setActivePower(null)}
              />
            )}
            <PowersPanel
              activePower={activePower}
              onSelect={setActivePower}
              size={timelineOpen ? 'lg' : 'sm'}
              floatHover={timelineOpen}
              board={board}
              viewerPower={viewerPower ?? undefined}
              players={detail?.players}
            />
          </HUDSlot>

          <HUDSlot
            position="bottom-center"
            className={`transition-transform duration-200 ease-out ${
              timelineOpen ? '-translate-y-[120px]' : ''
            }`}
          >
            <ProvinceInfoPill
              hover={hover}
              selectedProvinceId={selectedProvince?.id}
              board={board}
            />
            <ReadyBar
              status={viewingPast ? undefined : readiness.status}
              saving={orders.saving}
              votedSkip={readiness.votedSkip}
              pending={readiness.pending}
              onToggle={readiness.setReady}
              onSkip={readiness.skipGrace}
            />
          </HUDSlot>

          <HUDSlot
            position="bottom-right"
            className={`transition-transform duration-200 ease-out ${
              timelineOpen ? '-translate-y-[120px]' : ''
            }`}
          >
            <ZoomControls
              onZoomIn={zoomPan.zoomIn}
              onZoomOut={zoomPan.zoomOut}
              onReset={zoomPan.recenter}
              tilt={tilt}
            />
            <ChatToggle unread={total} onClick={toggleChat} />
            <PhaseTimelineTrigger
              open={timelineOpen}
              preview={timelinePreview}
              onClick={() => setTimelineOpen(!timelineOpen)}
            />
          </HUDSlot>

          {/* Hidden while a target is picked, so it doesn't cover the provinces to click. */}
          {selectedProvince && !picking.pick && (
            <ProvincePopover
              provinceId={selectedProvince.id}
              board={board}
              x={selectedProvince.x}
              y={selectedProvince.y}
              onClose={() => {
                startPick(null);
                setSelectedProvince(null);
              }}
            >
              {!viewingPast && (
                <OrderActions
                  provinceId={selectedProvince.id}
                  board={board}
                  entry={orders}
                  onPick={startPick}
                  onOrder={picking.finish}
                />
              )}
            </ProvincePopover>
          )}

          {chatOpen && (
            <div
              className={`pointer-events-none absolute right-[calc(2.5%+56px)] h-[440px] w-[360px] transition-[bottom] duration-200 ease-out ${
                timelineOpen ? 'bottom-[calc(3.5%+172px)]' : 'bottom-[calc(3.5%+52px)]'
              }`}
            >
              <ChatDrawer
                participantId={participantId}
                view={chatView}
                unreadByConversation={byConversation}
                onOpenConversation={openConversation}
                onShowList={showConversationList}
                onClose={closeChat}
              />
            </div>
          )}

          <GameEndedDialog ended={live.ended} onClose={live.dismissEnded} />
        </Themed>
      </div>
    </div>
  );
}
