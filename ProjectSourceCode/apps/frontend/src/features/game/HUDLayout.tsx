import { useRef, useState } from 'react';
import { useParams } from 'react-router';

import { Themed } from '../../components/Themed';
import { useTilt } from '../map/hooks/useTilt';
import { useZoomPan } from '../map/hooks/useZoomPan';
import { MapCanvas } from '../map/MapCanvas';
import type { Power } from '../map/powers';
import { useLiveChat } from './chat/live';
import { useUnreadCounts } from './chat/unread';
import { AppsDrawer } from './hud/AppsDrawer';
import { ChatDrawer } from './hud/ChatDrawer';
import { ChatToggle } from './hud/ChatToggle';
import { GamePanel } from './hud/GamePanel';
import { PhaseBadge } from './hud/PhaseBadge';
import { PhaseTimelineDrawer } from './hud/PhaseTimelineDrawer';
import { PhaseTimelineTrigger } from './hud/PhaseTimelineTrigger';
import { PowerDetailPanel } from './hud/PowerDetailPanel';
import { PowersPanel } from './hud/PowersPanel';
import { ProvincePopover } from './hud/ProvincePopover';
import { UserMenu } from './hud/UserMenu';
import { ZoomControls } from './hud/ZoomControls';
import { HUDSlot } from './HUDSlot';
import { MOCK_BOARD } from './mock-board';

type PlayablePower = Exclude<Power, 'neutral' | 'water'>;

export function HUDLayout() {
  const [activePower, setActivePower] = useState<PlayablePower | null>(null);
  const [timelineOpen, setTimelineOpen] = useState(false);

  const [chatOpen, setChatOpen] = useState(false);
  const [chatView, setChatView] = useState<'thread' | 'list'>('list');
  const [participantId, setParticipantId] = useState<string | null>(null);
  const { id: gameId = '' } = useParams();
  useLiveChat(gameId);

  // activeParticipantId is the conversation opened on the screen right now (undefined if there isn't one)
  const activeParticipantId = chatOpen && chatView === 'thread' ? participantId : undefined;
  const { total, byConversation, markRead } = useUnreadCounts(gameId, activeParticipantId);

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

  const [gamePanelExpanded, setGamePanelExpanded] = useState(false);
  const [selectedProvince, setSelectedProvince] = useState<{
    id: string;
    x: number;
    y: number;
  } | null>(null);
  const lastClickRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const zoomPan = useZoomPan({ wheel: true, keyboard: true });
  const tilt = useTilt({ keyboard: true });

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
          board={MOCK_BOARD}
          selectedProvinceId={selectedProvince?.id ?? null}
          onSelectProvince={(id) =>
            setSelectedProvince({
              id,
              x: lastClickRef.current.x,
              y: lastClickRef.current.y,
            })
          }
        />
        <Themed className="absolute inset-0 pointer-events-none">
          <HUDSlot position="top-right">
            <div className="flex flex-row items-center gap-3">
              <PhaseBadge />
              <AppsDrawer />
              <UserMenu />
            </div>
          </HUDSlot>

          <HUDSlot position="left">
            <GamePanel
              expanded={gamePanelExpanded}
              onToggle={() => setGamePanelExpanded(!gamePanelExpanded)}
            />
          </HUDSlot>

          {timelineOpen && <PhaseTimelineDrawer />}

          <HUDSlot
            position="bottom-left"
            className={`transition-transform duration-200 ease-out ${
              timelineOpen ? '-translate-y-2 translate-x-2' : ''
            }`}
          >
            {activePower && (
              <PowerDetailPanel power={activePower} onClose={() => setActivePower(null)} />
            )}
            <PowersPanel
              activePower={activePower}
              onSelect={setActivePower}
              size={timelineOpen ? 'lg' : 'sm'}
              floatHover={timelineOpen}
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
              onClick={() => setTimelineOpen(!timelineOpen)}
            />
          </HUDSlot>

          {selectedProvince && (
            <ProvincePopover
              provinceId={selectedProvince.id}
              x={selectedProvince.x}
              y={selectedProvince.y}
              onClose={() => setSelectedProvince(null)}
            />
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
        </Themed>
      </div>
    </div>
  );
}
