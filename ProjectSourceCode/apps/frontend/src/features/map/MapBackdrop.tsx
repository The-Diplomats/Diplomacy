import { useState } from 'react';
import { useLocation } from 'react-router';

import { useBackdropRequested } from './backdrop.ts';
import { MAP_EXTENSION_LEFT, MAP_EXTENSION_X, MAP_EXTENSION_Y } from './constants.ts';
import { useLayerToggles } from './hooks/useLayerToggles.ts';
import { useZoomPan } from './hooks/useZoomPan.ts';
import { MapBoard } from './MapBoard.tsx';
import { MapProvider } from './MapContext.tsx';
import { useMapData } from './useMapData.ts';

// A filter on the map layer is drawn once and kept; a full-screen backdrop-filter over the map made
// the GPU re-blur the whole map on every visit and froze the screen for over a second.
const BLURRED_ROUTES = ['/lobby', '/rules', '/join'];
const BACKDROP_BLUR = 'blur(8px)';

// Fullscreen Deluxe-styled map backdrop for non-game pages (login, lobby, etc). Zoom + drag-pan
// via useZoomPan. Hidden on /game/* routes where MapCanvas takes over, unless a page asks for it.
export function MapBackdrop() {
  const { data } = useMapData();
  const location = useLocation();
  const toggles = useLayerToggles();
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const zoomPan = useZoomPan();
  const requested = useBackdropRequested();
  const isGameRoute = location.pathname.startsWith('/game/');
  const blurred = requested || BLURRED_ROUTES.some((route) => location.pathname.startsWith(route));

  if ((isGameRoute && !requested) || !data) {
    return null;
  }

  const cursor = zoomPan.zoom > 1 ? (zoomPan.isDragging ? 'grabbing' : 'grab') : 'default';

  return (
    <div
      ref={zoomPan.viewportRef}
      className="fixed inset-0 z-0 overflow-hidden bg-black"
      onPointerDown={zoomPan.onPointerDown}
      onPointerMove={zoomPan.onPointerMove}
      onPointerUp={zoomPan.onPointerUp}
      onPointerCancel={zoomPan.onPointerUp}
      style={{ cursor, touchAction: 'none', contain: 'paint', isolation: 'isolate' }}
    >
      <div
        className="h-full w-full"
        style={{
          transform: `translate(${zoomPan.pan.x}px, ${zoomPan.pan.y}px) scale(${zoomPan.zoom})`,
          transformOrigin: 'center center',
          willChange: 'transform',
          filter: blurred ? BACKDROP_BLUR : undefined,
        }}
      >
        <svg
          viewBox={`${-MAP_EXTENSION_LEFT} ${-MAP_EXTENSION_Y} ${data.width + MAP_EXTENSION_X} ${data.height + 2 * MAP_EXTENSION_Y}`}
          preserveAspectRatio="xMidYMid meet"
          className="h-full w-full"
          style={{ pointerEvents: 'none' }}
        >
          <MapProvider data={data} toggles={toggles}>
            <MapBoard
              hoveredId={hoveredId}
              onHoverEnter={setHoveredId}
              onHoverLeave={(id) => setHoveredId((current) => (current === id ? null : current))}
            />
          </MapProvider>
        </svg>
      </div>
    </div>
  );
}
