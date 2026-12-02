import type { CSSProperties } from 'react';

import { BOARD_THICKNESS, FRAME_EDGE_COLOR } from './constants.ts';

/** Needs a `preserve-3d` parent. */
export function BoardEdges() {
  return (
    <>
      <div style={{ ...FACE, ...FRONT }} />
      <div style={{ ...FACE, ...LEFT }} />
      <div style={{ ...FACE, ...RIGHT }} />
    </>
  );
}

const FACE: CSSProperties = { position: 'absolute', pointerEvents: 'none' };

const FRONT: CSSProperties = {
  left: 0,
  top: '100%',
  width: '100%',
  height: BOARD_THICKNESS,
  transformOrigin: 'top',
  transform: 'rotateX(-90deg)',
  background: shade(0.3),
};

const LEFT: CSSProperties = {
  right: '100%',
  top: 0,
  width: BOARD_THICKNESS,
  height: '100%',
  transformOrigin: 'right',
  transform: 'rotateY(-90deg)',
  background: shade(0.15),
};

const RIGHT: CSSProperties = {
  left: '100%',
  top: 0,
  width: BOARD_THICKNESS,
  height: '100%',
  transformOrigin: 'left',
  transform: 'rotateY(90deg)',
  background: shade(0.45),
};

function shade(darkness: number): string {
  return `color-mix(in oklab, ${FRAME_EDGE_COLOR}, black ${darkness * 100}%)`;
}
