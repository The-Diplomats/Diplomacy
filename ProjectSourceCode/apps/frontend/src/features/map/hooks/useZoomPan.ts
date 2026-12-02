import { useCallback, useEffect, useRef, useState } from 'react';

import {
  DRAG_THRESHOLD_PX,
  KEY_ZOOM_STEP,
  MAX_ZOOM,
  MIN_ZOOM,
  WHEEL_ZOOM_SPEED,
} from '../constants.ts';

const LINE_PX = 33;

export type ZoomPan = {
  zoom: number;
  pan: { x: number; y: number };
  isDragging: boolean;
  viewportRef: (element: HTMLDivElement | null) => void;
  onPointerDown: (e: React.PointerEvent) => void;
  onPointerMove: (e: React.PointerEvent) => void;
  onPointerUp: (e: React.PointerEvent) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  recenter: () => void;
};

type Options = {
  // Attach the wheel listener for mouse-wheel zoom. Off by default so the hook can decorate
  // non-game pages without blocking Ctrl/Cmd+wheel browser zoom.
  wheel?: boolean;
  // Attach the global Ctrl/Cmd +/-/0 keyboard listener. Off by default for the same reason.
  keyboard?: boolean;
};

// Pan is clamped so the zoomed map's edges never come inside its box.
export function useZoomPan({ wheel = false, keyboard = false }: Options = {}): ZoomPan {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const viewportElementRef = useRef<HTMLDivElement | null>(null);
  const [viewportElement, setViewportElement] = useState<HTMLDivElement | null>(null);
  const viewportRef = useCallback((element: HTMLDivElement | null) => {
    viewportElementRef.current = element;
    setViewportElement(element);
  }, []);
  const dragStart = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const pressed = useRef(false);
  const zoomRef = useRef(zoom);
  const panRef = useRef(pan);
  zoomRef.current = zoom;
  panRef.current = pan;

  const clampPan = (p: { x: number; y: number }, z: number) => {
    const el = viewportElementRef.current;
    if (!el) {
      return p;
    }
    const maxX = (el.clientWidth * (z - 1)) / 2;
    const maxY = (el.clientHeight * (z - 1)) / 2;
    return {
      x: Math.max(-maxX, Math.min(maxX, p.x)),
      y: Math.max(-maxY, Math.min(maxY, p.y)),
    };
  };

  useEffect(() => {
    if (!keyboard) {
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) {
        return;
      }
      if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        setZoom((z) => {
          const next = Math.min(MAX_ZOOM, z * KEY_ZOOM_STEP);
          setPan((p) => clampPan(p, next));
          return next;
        });
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        setZoom((z) => {
          const next = Math.max(MIN_ZOOM, z / KEY_ZOOM_STEP);
          setPan((p) => clampPan(p, next));
          return next;
        });
      } else if (e.key === '0') {
        e.preventDefault();
        setZoom(1);
        setPan({ x: 0, y: 0 });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [keyboard]);

  useEffect(() => {
    const el = viewportElement;
    if (!el || !wheel) {
      return;
    }
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const cx = e.clientX - rect.left - rect.width / 2;
      const cy = e.clientY - rect.top - rect.height / 2;
      const currentZoom = zoomRef.current;
      const currentPan = panRef.current;
      // Firefox reports mouse wheels in lines rather than pixels.
      const deltaPx = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * LINE_PX : e.deltaY;
      const factor = Math.exp(-deltaPx * WHEEL_ZOOM_SPEED);
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, currentZoom * factor));
      const ratio = nextZoom / currentZoom;
      const nextPan = {
        x: cx - (cx - currentPan.x) * ratio,
        y: cy - (cy - currentPan.y) * ratio,
      };
      setZoom(nextZoom);
      setPan(clampPan(nextPan, nextZoom));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [viewportElement, wheel]);

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || zoom <= 1) {
      return;
    }
    dragStart.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
    pressed.current = true;
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (pressed.current && !isDragging) {
      const distance = Math.hypot(e.clientX - dragStart.current.x, e.clientY - dragStart.current.y);
      if (distance > DRAG_THRESHOLD_PX) {
        setIsDragging(true);
        viewportElementRef.current?.setPointerCapture(e.pointerId);
      }
    }
    if (!isDragging) {
      return;
    }
    const next = {
      x: dragStart.current.panX + (e.clientX - dragStart.current.x),
      y: dragStart.current.panY + (e.clientY - dragStart.current.y),
    };
    setPan(clampPan(next, zoom));
  };

  const onPointerUp = (e: React.PointerEvent) => {
    pressed.current = false;
    setIsDragging(false);
    viewportElementRef.current?.releasePointerCapture(e.pointerId);
  };

  const zoomIn = () => {
    setZoom((z) => {
      const next = Math.min(MAX_ZOOM, z * KEY_ZOOM_STEP);
      setPan((p) => clampPan(p, next));
      return next;
    });
  };

  const zoomOut = () => {
    setZoom((z) => {
      const next = Math.max(MIN_ZOOM, z / KEY_ZOOM_STEP);
      setPan((p) => clampPan(p, next));
      return next;
    });
  };

  const recenter = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  return {
    zoom,
    pan,
    isDragging,
    viewportRef,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    zoomIn,
    zoomOut,
    recenter,
  };
}
