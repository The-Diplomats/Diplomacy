import type { BoardState } from '@diplomacy/contracts';
import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber';
import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { type Group, PerspectiveCamera } from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';

import { MAP_PERSPECTIVE_PX } from '../constants.ts';
import type { PiecePositions } from '../positions.ts';
import type { MapData } from '../types.ts';
import { Chips } from './Chips.tsx';
import { followMatrix, mapMatrix } from './follow.ts';
import { Lighting } from './Lighting.tsx';
import { MODEL_URL, Pieces } from './Pieces.tsx';
import { LIGHTS } from './style.ts';

type Props = {
  board: BoardState;
  data: MapData;
  positions: PiecePositions;
  /** The tilted layer and, inside it, the panned and zoomed board the scene follows. */
  tiltRef: RefObject<HTMLDivElement | null>;
  planeRef: RefObject<HTMLDivElement | null>;
};

export default function BoardScene({ board, data, positions, tiltRef, planeRef }: Props) {
  // The loader keeps a failed load's error for good; forgetting it lets the next visit try again.
  useEffect(
    () => () => {
      useLoader.clear(STLLoader, [MODEL_URL.army, MODEL_URL.fleet]);
    },
    [],
  );

  return (
    <Canvas
      frameloop="demand"
      shadows="percentage"
      dpr={[1, 2]}
      gl={{ alpha: true, antialias: true }}
      // Canvas turns pointer events back on for its own wrapper, which would cover the map.
      style={{ pointerEvents: 'none' }}
    >
      <CssCamera />
      {/* Outside the board: three takes a hemisphere light's sky from its world position. */}
      <hemisphereLight args={['#ffffff', '#5a4632', LIGHTS.fill]} position={[0, 0, 1]} />
      <FollowBoard tiltRef={tiltRef} planeRef={planeRef} data={data}>
        <Lighting data={data} />
        <Chips board={board} data={data} />
        <Pieces board={board} positions={positions} />
      </FollowBoard>
    </Canvas>
  );
}

// The same projection as the CSS `perspective` on the map's viewport: the eye sits that far in
// front of the board's centre, which is the canvas centre.
function CssCamera() {
  const set = useThree((state) => state.set);
  const size = useThree((state) => state.size);
  const camera = useMemo(() => new PerspectiveCamera(), []);

  useLayoutEffect(() => {
    camera.fov = (2 * Math.atan(size.height / 2 / MAP_PERSPECTIVE_PX) * 180) / Math.PI;
    camera.aspect = size.width / size.height;
    camera.near = 10;
    camera.far = MAP_PERSPECTIVE_PX * 10;
    camera.position.set(0, 0, MAP_PERSPECTIVE_PX);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    set({ camera });
  }, [camera, set, size]);
  return null;
}

type FollowProps = {
  tiltRef: RefObject<HTMLDivElement | null>;
  planeRef: RefObject<HTMLDivElement | null>;
  data: MapData;
  children: ReactNode;
};

// Copies the CSS transforms of the tilt and pan/zoom layers, read from the browser each frame they
// change (eases included), so the scene stays glued to the map without redoing CSS's maths.
// Children are placed in map coordinates; up from the board is -z.
function FollowBoard({ tiltRef, planeRef, data, children }: FollowProps) {
  const boardGroup = useRef<Group>(null);
  const mapGroup = useRef<Group>(null);
  const invalidate = useThree((state) => state.invalidate);

  useEffect(() => {
    const tilt = tiltRef.current;
    const plane = planeRef.current;
    if (!tilt || !plane) {
      return;
    }
    const moving = new Set<EventTarget>();
    let frame = 0;
    const tick = () => {
      invalidate();
      frame = moving.size > 0 ? requestAnimationFrame(tick) : 0;
    };
    const onRun = (event: Event) => {
      if (event.target !== tilt && event.target !== plane) {
        return;
      }
      moving.add(event.target);
      if (!frame) {
        frame = requestAnimationFrame(tick);
      }
    };
    const onEnd = (event: Event) => {
      if (event.target) {
        moving.delete(event.target);
      }
      invalidate();
    };
    const styles = new MutationObserver(() => invalidate());
    const sizes = new ResizeObserver(() => invalidate());
    for (const element of [tilt, plane]) {
      styles.observe(element, { attributes: true, attributeFilter: ['style'] });
      sizes.observe(element);
    }
    tilt.addEventListener('transitionrun', onRun);
    tilt.addEventListener('transitionend', onEnd);
    tilt.addEventListener('transitioncancel', onEnd);
    return () => {
      cancelAnimationFrame(frame);
      styles.disconnect();
      sizes.disconnect();
      tilt.removeEventListener('transitionrun', onRun);
      tilt.removeEventListener('transitionend', onEnd);
      tilt.removeEventListener('transitioncancel', onEnd);
    };
  }, [invalidate, planeRef, tiltRef]);

  useFrame(() => {
    const tilt = tiltRef.current;
    const plane = planeRef.current;
    if (!tilt || !plane || !boardGroup.current || !mapGroup.current) {
      return;
    }
    const width = plane.clientWidth;
    const height = plane.clientHeight;
    boardGroup.current.matrix.copy(followMatrix(tilt, plane, width, height));
    mapGroup.current.matrix.copy(mapMatrix(data, width, height));
    boardGroup.current.matrixWorldNeedsUpdate = true;
  }, -1);

  return (
    <group ref={boardGroup} matrixAutoUpdate={false}>
      <group ref={mapGroup} matrixAutoUpdate={false}>
        {children}
      </group>
    </group>
  );
}
