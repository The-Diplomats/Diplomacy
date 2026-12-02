import type { BoardState, Power, UnitType } from '@diplomacy/contracts';
import { useLoader } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { type BufferGeometry, MeshStandardMaterial } from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

import type { PiecePositions } from '../positions.ts';
import { PIECE_FINISH, PIECE_SCALE } from './style.ts';

const CREASE_ANGLE = (35 * Math.PI) / 180;
export const MODEL_URL: Record<UnitType, string> = {
  army: '/models/army.stl',
  fleet: '/models/fleet.stl',
};

type Props = {
  board: BoardState;
  positions: PiecePositions;
};

/** In map coordinates, where up from the board is -z. */
export function Pieces({ board, positions }: Props) {
  const [armyModel, fleetModel] = useLoader(STLLoader, [MODEL_URL.army, MODEL_URL.fleet]);
  const models = useMemo(
    () => ({ army: shapePiece(armyModel!), fleet: shapePiece(fleetModel!) }),
    [armyModel, fleetModel],
  );
  const materials = useMemo(() => finishes(), []);
  useEffect(
    () => () => {
      models.army.geometry.dispose();
      models.fleet.geometry.dispose();
      Object.values(materials).forEach((material) => material.dispose());
    },
    [models, materials],
  );

  return (
    <>
      {board.units.map((unit) => {
        const spot = positions[unit.location]?.unit;
        return (
          spot && (
            <mesh
              key={`unit-${unit.location}`}
              geometry={models[unit.type].geometry}
              material={materials[unit.owner]}
              position={[spot.x, spot.y, 0]}
              rotation={[0, 0, radians(spot.angle)]}
              castShadow
            />
          )
        );
      })}
      {board.dislodged.map(({ unit }) => {
        const spot = positions[unit.location]?.dislodged;
        const model = models[unit.type];
        // Turned, then knocked over onto its side along its length.
        return (
          spot && (
            <mesh
              key={`dislodged-${unit.location}`}
              geometry={model.geometry}
              material={materials[unit.owner]}
              position={[spot.x, spot.y, -model.halfWidth]}
              rotation={[Math.PI / 2, 0, radians(spot.angle), 'ZYX']}
              castShadow
            />
          )
        );
      })}
    </>
  );
}

// The models stand on z = 0 with their length along y. Centred on their base, turned to lie
// east-west, and flipped so they stand on the board's -z.
function shapePiece(model: BufferGeometry): { geometry: BufferGeometry; halfWidth: number } {
  const geometry = model.clone();
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  geometry.translate(-(box.min.x + box.max.x) / 2, -(box.min.y + box.max.y) / 2, -box.min.z);
  geometry.rotateZ(Math.PI / 2);
  geometry.rotateX(Math.PI);
  geometry.scale(PIECE_SCALE, PIECE_SCALE, PIECE_SCALE);
  return {
    geometry: toCreasedNormals(geometry, CREASE_ANGLE),
    halfWidth: ((box.max.x - box.min.x) / 2) * PIECE_SCALE,
  };
}

function finishes(): Record<Power, MeshStandardMaterial> {
  return Object.fromEntries(
    Object.entries(PIECE_FINISH).map(([power, finish]) => [
      power,
      new MeshStandardMaterial(finish),
    ]),
  ) as Record<Power, MeshStandardMaterial>;
}

function radians(degrees = 0): number {
  return (degrees * Math.PI) / 180;
}
