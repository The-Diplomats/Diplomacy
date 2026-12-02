import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { type DirectionalLight, DoubleSide, Object3D, PMREMGenerator } from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

import { MAP_EXTENSION_LEFT, MAP_EXTENSION_X, MAP_EXTENSION_Y } from '../constants.ts';
import type { MapData } from '../types.ts';
import { ENV_MAP_INTENSITY, LIGHTS } from './style.ts';

const LIGHT_DISTANCE = 2500;

/** In map coordinates, where up from the board is -z, so the lights turn with the board. */
export function Lighting({ data }: { data: MapData }) {
  const { center, half, key, rim } = useMemo(() => layout(data), [data]);
  const keyLight = useRef<DirectionalLight>(null);
  const target = useMemo(() => {
    const object = new Object3D();
    object.position.set(center.x, center.y, 0);
    return object;
  }, [center]);

  // The shadow camera ignores the board's scale, so its box is sized in scene units each frame.
  useFrame(() => {
    const light = keyLight.current;
    if (!light) {
      return;
    }
    light.updateWorldMatrix(true, false);
    const scale = light.matrixWorld.getMaxScaleOnAxis();
    const camera = light.shadow.camera;
    camera.left = -half * scale;
    camera.right = half * scale;
    camera.top = half * scale;
    camera.bottom = -half * scale;
    camera.near = 1;
    camera.far = LIGHT_DISTANCE * 2 * scale;
    camera.updateProjectionMatrix();
  });

  return (
    <>
      <primitive object={target} />
      <directionalLight
        ref={keyLight}
        position={key}
        target={target}
        color={LIGHTS.key.color}
        intensity={LIGHTS.key.intensity}
        castShadow
        shadow-mapSize={[4096, 4096]}
        shadow-bias={-0.0005}
        shadow-normalBias={0.02}
        shadow-radius={2}
      />
      <directionalLight
        position={rim}
        target={target}
        color={LIGHTS.rim.color}
        intensity={LIGHTS.rim.intensity}
      />
      <mesh position={[center.x, center.y, -0.05]} receiveShadow>
        <planeGeometry args={[half * 2, half * 2]} />
        <shadowMaterial opacity={LIGHTS.shadowOpacity} side={DoubleSide} />
      </mesh>
      <RoomLight />
    </>
  );
}

// Reflections for the metal finishes; the board itself is drawn by the browser, not lit here.
function RoomLight() {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  useEffect(() => {
    const generator = new PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const environment = generator.fromScene(room, 0.04);
    room.dispose();
    scene.environment = environment.texture;
    scene.environmentIntensity = ENV_MAP_INTENSITY;
    return () => {
      scene.environment = null;
      environment.dispose();
      generator.dispose();
    };
  }, [gl, scene]);
  return null;
}

function layout(data: MapData) {
  const width = data.width + MAP_EXTENSION_X;
  const height = data.height + 2 * MAP_EXTENSION_Y;
  const center = { x: width / 2 - MAP_EXTENSION_LEFT, y: height / 2 - MAP_EXTENSION_Y };
  const toward = { x: LIGHTS.keyFrom.x - center.x, y: LIGHTS.keyFrom.y - center.y };
  const length = Math.hypot(toward.x, toward.y);
  const direction = { x: toward.x / length, y: toward.y / length };
  return {
    center,
    half: Math.max(width, height) * 0.6,
    key: lightFrom(center, direction, LIGHTS.key.elevationDeg),
    rim: lightFrom(center, { x: -direction.x, y: -direction.y }, LIGHTS.rim.elevationDeg),
  };
}

function lightFrom(
  center: { x: number; y: number },
  direction: { x: number; y: number },
  elevationDeg: number,
): [number, number, number] {
  const elevation = (elevationDeg * Math.PI) / 180;
  const across = Math.cos(elevation) * LIGHT_DISTANCE;
  return [
    center.x + direction.x * across,
    center.y + direction.y * across,
    -Math.sin(elevation) * LIGHT_DISTANCE,
  ];
}
