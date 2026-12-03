import type { BoardState } from '@diplomacy/contracts';
import { lazy, Suspense, useCallback, useMemo, useRef, useState } from 'react';

import { ErrorBoundary } from '../../components/ErrorBoundary.tsx';
import { BoardEdges } from './BoardEdges.tsx';
import {
  DRAG_THRESHOLD_PX,
  MAP_EXTENSION_LEFT,
  MAP_EXTENSION_X,
  MAP_EXTENSION_Y,
  MAP_PERSPECTIVE_PX,
} from './constants.ts';
import { useLayerToggles } from './hooks/useLayerToggles.ts';
import type { Tilt } from './hooks/useTilt.ts';
import type { ZoomPan } from './hooks/useZoomPan.ts';
import { FlatPieces } from './layers/FlatPieces.tsx';
import { type DrawnOrder, OrderArrows } from './layers/OrderArrows.tsx';
import { TargetHighlights } from './layers/TargetHighlights.tsx';
import { MapBoard } from './MapBoard.tsx';
import { MapProvider } from './MapContext.tsx';
import { piecePositions } from './positions.ts';
import { useMapData } from './useMapData.ts';
import { supportsWebGL } from './webgl.ts';

const BoardScene = lazy(() => import('./three/BoardScene.tsx'));

type Props = {
  zoomPan: ZoomPan;
  onSelectProvince?: (id: string) => void;
  onHoverProvince?: (id: string | null) => void;
  selectedProvinceId?: string | null;
  tilt?: Tilt;
  board?: BoardState;
  orders?: readonly DrawnOrder[];
  /** Provinces to outline as places the player can click. */
  targets?: ReadonlySet<string>;
};

export function MapCanvas({
  zoomPan,
  onSelectProvince,
  onHoverProvince,
  selectedProvinceId,
  tilt,
  board,
  orders,
  targets,
}: Props) {
  const { data } = useMapData();
  const toggles = useLayerToggles();
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [internalSelected, setInternalSelected] = useState<string | null>(null);
  const [sceneFailed, setSceneFailed] = useState(false);
  const hoveredRef = useRef<string | null>(null);
  const tiltRef = useRef<HTMLDivElement>(null);
  const planeRef = useRef<HTMLDivElement>(null);
  const pressedAt = useRef<{ x: number; y: number } | null>(null);
  const positions = useMemo(() => (data ? piecePositions(data) : {}), [data]);

  const isControlled = selectedProvinceId !== undefined;
  const handleClick = useCallback(
    (id: string) => {
      if (!isControlled) {
        setInternalSelected(id);
      }
      onSelectProvince?.(id);
    },
    [isControlled, onSelectProvince],
  );
  const handleHoverEnter = useCallback(
    (id: string) => {
      hoveredRef.current = id;
      setHoveredId(id);
      onHoverProvince?.(id);
    },
    [onHoverProvince],
  );
  const handleHoverLeave = useCallback(
    (id: string) => {
      // Leaving one province can arrive after entering the next; only the one still hovered clears.
      if (hoveredRef.current !== id) {
        return;
      }
      hoveredRef.current = null;
      setHoveredId(null);
      onHoverProvince?.(null);
    },
    [onHoverProvince],
  );

  if (!data) {
    return null;
  }

  const selected = isControlled ? selectedProvinceId : internalSelected;

  // Selected province gets the hover treatment too; gives a persistent highlight until the
  // player clicks elsewhere. HUD will replace this with its own treatment later.
  const activeHoverId = hoveredId ?? selected;

  const showScene = supportsWebGL() && !sceneFailed;
  const cursor = zoomPan.zoom > 1 ? (zoomPan.isDragging ? 'grabbing' : 'grab') : 'default';

  return (
    <>
      <div
        ref={zoomPan.viewportRef}
        className="absolute inset-0 z-0"
        onPointerDown={(event) => {
          pressedAt.current = { x: event.clientX, y: event.clientY };
          tilt?.onPointerDown(event);
          zoomPan.onPointerDown(event);
        }}
        onPointerMove={(event) => {
          tilt?.onPointerMove(event);
          zoomPan.onPointerMove(event);
        }}
        onPointerUp={(event) => {
          tilt?.onPointerUp(event);
          zoomPan.onPointerUp(event);
        }}
        onPointerCancel={(event) => {
          tilt?.onPointerUp(event);
          zoomPan.onPointerUp(event);
        }}
        // A pan ends with a click on whatever province is under the pointer; that isn't a selection.
        onClickCapture={(event) => {
          const start = pressedAt.current;
          if (
            start &&
            Math.hypot(event.clientX - start.x, event.clientY - start.y) > DRAG_THRESHOLD_PX
          ) {
            event.stopPropagation();
          }
        }}
        onLostPointerCapture={tilt?.onLostPointerCapture}
        onContextMenu={tilt ? (event) => event.preventDefault() : undefined}
        style={{
          cursor: tilt?.isDragging ? 'ns-resize' : cursor,
          touchAction: 'none',
          isolation: 'isolate',
          perspective: `${MAP_PERSPECTIVE_PX}px`,
        }}
      >
        {/* Not pointer targets: tilted, they share a depth with the map and win every few rows. */}
        <div
          ref={tiltRef}
          className={`pointer-events-none h-full w-full ${tilt?.isDragging ? '' : 'transition-transform duration-500 ease-in-out motion-reduce:transition-none'}`}
          style={{ transform: `rotateX(${tilt?.angle ?? 0}deg)`, transformStyle: 'preserve-3d' }}
        >
          <div
            ref={planeRef}
            className={`pointer-events-none h-full w-full ${zoomPan.isDragging ? '' : 'transition-transform duration-180 ease-out motion-reduce:transition-none'}`}
            style={{
              transform: `translate(${zoomPan.pan.x}px, ${zoomPan.pan.y}px) scale3d(${zoomPan.zoom}, ${zoomPan.zoom}, ${zoomPan.zoom})`,
              transformOrigin: 'center center',
              transformStyle: 'preserve-3d',
              containerType: 'size',
              willChange: 'transform',
            }}
          >
            <BoardEdges />
            <svg
              viewBox={`${-MAP_EXTENSION_LEFT} ${-MAP_EXTENSION_Y} ${data.width + MAP_EXTENSION_X} ${data.height + 2 * MAP_EXTENSION_Y}`}
              preserveAspectRatio="xMidYMid meet"
              className="h-full w-full"
              style={{ pointerEvents: 'none' }}
            >
              <MapProvider data={data} toggles={toggles} board={board}>
                <MapBoard
                  hoveredId={activeHoverId}
                  onHoverEnter={handleHoverEnter}
                  onHoverLeave={handleHoverLeave}
                  onClickProvince={handleClick}
                />
                {targets && targets.size > 0 && <TargetHighlights provinces={targets} />}
                {orders && orders.length > 0 && (
                  <OrderArrows orders={orders} positions={positions} />
                )}
                {board && !showScene && <FlatPieces board={board} positions={positions} />}
              </MapProvider>
            </svg>
          </div>
        </div>
      </div>
      {board && showScene && (
        // Screen-sized and centred on the board, so tilted pieces can reach past its box like the map.
        <div className="pointer-events-none absolute top-1/2 left-1/2 h-screen w-screen -translate-x-1/2 -translate-y-1/2">
          {/* The 3D pieces are optional: if their chunk, models or renderer fail, flat ones take over. */}
          <ErrorBoundary
            fallback={null}
            onError={() => {
              setSceneFailed(true);
              void import('./three/models.ts').then(
                ({ forgetModels }) => forgetModels(),
                () => {},
              );
            }}
          >
            <Suspense fallback={null}>
              <BoardScene
                board={board}
                data={data}
                positions={positions}
                tiltRef={tiltRef}
                planeRef={planeRef}
              />
            </Suspense>
          </ErrorBoundary>
        </div>
      )}
    </>
  );
}
