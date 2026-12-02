import { useEffect, useRef, useState } from 'react';

import { DRAG_TILT_DEG_PER_PX, MAP_TILT_DEG, MAX_TILT_DEG, TILT_STEP_DEG } from '../constants.ts';

export type Tilt = {
  angle: number;
  isDragging: boolean;
  tiltMore: () => void;
  tiltLess: () => void;
  toggle: () => void;
  onPointerDown: (event: React.PointerEvent) => void;
  onPointerMove: (event: React.PointerEvent) => void;
  onPointerUp: (event: React.PointerEvent) => void;
  onLostPointerCapture: () => void;
};

type Options = {
  keyboard?: boolean;
};

export function useTilt({ keyboard = false }: Options = {}): Tilt {
  const [angle, setAngle] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragStart = useRef<{ y: number; angle: number } | null>(null);

  useEffect(() => {
    if (!keyboard) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (
        !event.shiftKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.defaultPrevented ||
        isTyping(event.target)
      ) {
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setAngle((current) => clamp(current + TILT_STEP_DEG));
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        setAngle((current) => clamp(current - TILT_STEP_DEG));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [keyboard]);

  const onPointerDown = (event: React.PointerEvent) => {
    if (event.button !== 2) {
      return;
    }
    dragStart.current = { y: event.clientY, angle };
    setIsDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const endDrag = () => {
    dragStart.current = null;
    setIsDragging(false);
  };

  const onPointerUp = (event: React.PointerEvent) => {
    if (!dragStart.current) {
      return;
    }
    endDrag();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const onPointerMove = (event: React.PointerEvent) => {
    if (!dragStart.current) {
      return;
    }
    // The release can happen outside the window, where no pointerup reaches the board.
    if ((event.buttons & 2) === 0) {
      onPointerUp(event);
      return;
    }
    const { y, angle: startAngle } = dragStart.current;
    setAngle(clamp(startAngle + (y - event.clientY) * DRAG_TILT_DEG_PER_PX));
  };

  return {
    angle,
    isDragging,
    tiltMore: () => setAngle((current) => clamp(current + TILT_STEP_DEG)),
    tiltLess: () => setAngle((current) => clamp(current - TILT_STEP_DEG)),
    toggle: () => setAngle((current) => (current > 0 ? 0 : MAP_TILT_DEG)),
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onLostPointerCapture: endDrag,
  };
}

function clamp(angle: number): number {
  return Math.max(0, Math.min(MAX_TILT_DEG, angle));
}

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}
