import { useState } from 'react';

import { BoardEdges } from './BoardEdges.tsx';
import {
  MAP_EXTENSION_LEFT,
  MAP_EXTENSION_X,
  MAP_EXTENSION_Y,
  MAP_PERSPECTIVE_PX,
} from './constants.ts';
import { useLayerToggles } from './hooks/useLayerToggles.ts';
import type { Tilt } from './hooks/useTilt.ts';
import type { ZoomPan } from './hooks/useZoomPan.ts';
import { MapBoard } from './MapBoard.tsx';
import { MapProvider } from './MapContext.tsx';
import { useMapData } from './useMapData.ts';

type Props = {
  zoomPan: ZoomPan;
  onSelectProvince?: (id: string) => void;
  selectedProvinceId?: string | null;
  tilt?: Tilt;
};

export function MapCanvas({ zoomPan, onSelectProvince, selectedProvinceId, tilt }: Props) {
  const { data } = useMapData();
  const toggles = useLayerToggles();
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [internalSelected, setInternalSelected] = useState<string | null>(null);

  if (!data) {
    return null;
  }

  const isControlled = selectedProvinceId !== undefined;
  const selected = isControlled ? selectedProvinceId : internalSelected;

  const handleClick = (id: string) => {
    if (!isControlled) {
      setInternalSelected(id);
    }
    onSelectProvince?.(id);
  };

  // Selected province gets the hover treatment too; gives a persistent highlight until the
  // player clicks elsewhere. HUD will replace this with its own treatment later.
  const activeHoverId = hoveredId ?? selected;

  const cursor = zoomPan.zoom > 1 ? (zoomPan.isDragging ? 'grabbing' : 'grab') : 'default';

  return (
    <div
      ref={zoomPan.viewportRef}
      className="absolute inset-0 z-0"
      onPointerDown={(event) => {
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
      onLostPointerCapture={tilt?.onLostPointerCapture}
      onContextMenu={tilt ? (event) => event.preventDefault() : undefined}
      style={{
        cursor: tilt?.isDragging ? 'ns-resize' : cursor,
        touchAction: 'none',
        isolation: 'isolate',
        perspective: `${MAP_PERSPECTIVE_PX}px`,
      }}
    >
      <div
        className={`h-full w-full ${tilt?.isDragging ? '' : 'transition-transform duration-500 ease-in-out motion-reduce:transition-none'}`}
        style={{ transform: `rotateX(${tilt?.angle ?? 0}deg)`, transformStyle: 'preserve-3d' }}
      >
        <div
          className={`h-full w-full ${zoomPan.isDragging ? '' : 'transition-transform duration-180 ease-out motion-reduce:transition-none'}`}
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
            <MapProvider data={data} toggles={toggles}>
              <MapBoard
                hoveredId={activeHoverId}
                onHoverEnter={setHoveredId}
                onHoverLeave={(id) => setHoveredId((current) => (current === id ? null : current))}
                onClickProvince={handleClick}
              />
            </MapProvider>
          </svg>
        </div>
      </div>
    </div>
  );
}
