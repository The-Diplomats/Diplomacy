import type { BoardState, Power } from '@diplomacy/contracts';
import { useThree } from '@react-three/fiber';
import { useEffect, useMemo, useState } from 'react';
import { CanvasTexture, CylinderGeometry, MeshStandardMaterial, SRGBColorSpace } from 'three';

import austria from '../../../assets/flags/austria.svg?url';
import england from '../../../assets/flags/england.svg?url';
import france from '../../../assets/flags/france.svg?url';
import germany from '../../../assets/flags/germany.svg?url';
import italy from '../../../assets/flags/italy.svg?url';
import russia from '../../../assets/flags/russia.svg?url';
import turkey from '../../../assets/flags/turkey.svg?url';
import { starPosition } from '../positions.ts';
import type { MapData } from '../types.ts';
import { CHIP, PIECE_FINISH } from './style.ts';

const FLAG_URL: Record<Power, string> = {
  austria,
  england,
  france,
  germany,
  italy,
  russia,
  turkey,
};
const FACE_PX = 512;

type Props = {
  board: BoardState;
  data: MapData;
};

/** The owner's flag on each owned supply centre's star, in map coordinates (up is -z). */
export function Chips({ board, data }: Props) {
  const faces = useFlagFaces();
  const geometry = useMemo(() => {
    const cylinder = new CylinderGeometry(CHIP.radius, CHIP.radius, CHIP.height, 48);
    // The cap's texture runs along z; a quarter turn first keeps the flag upright on the board.
    cylinder.rotateY(Math.PI / 2);
    cylinder.rotateX(-Math.PI / 2);
    return cylinder;
  }, []);
  const side = useMemo(() => new MeshStandardMaterial({ color: CHIP.side, roughness: 0.8 }), []);
  useEffect(
    () => () => {
      geometry.dispose();
      side.dispose();
    },
    [geometry, side],
  );

  if (!faces) {
    return null;
  }
  return (
    <>
      {data.supplyCenters.map((supplyCenter) => {
        const owner = board.supplyCenters[supplyCenter.id];
        if (!owner) {
          return null;
        }
        const star = starPosition(supplyCenter);
        return (
          <mesh
            key={supplyCenter.id}
            geometry={geometry}
            material={[side, faces[owner], side]}
            position={[star.x, star.y, -CHIP.height / 2]}
            receiveShadow
          />
        );
      })}
    </>
  );
}

function useFlagFaces(): Record<Power, MeshStandardMaterial> | null {
  const invalidate = useThree((state) => state.invalidate);
  const anisotropy = useThree((state) => state.gl.capabilities.getMaxAnisotropy());
  const [faces, setFaces] = useState<Record<Power, MeshStandardMaterial> | null>(null);

  useEffect(() => {
    let cancelled = false;
    const powers = Object.keys(FLAG_URL) as Power[];
    void Promise.allSettled(powers.map((power) => drawFace(FLAG_URL[power], anisotropy))).then(
      (results) => {
        if (cancelled) {
          results.forEach((result) => result.status === 'fulfilled' && result.value.dispose());
          return;
        }
        setFaces(
          Object.fromEntries(
            powers.map((power, index) => {
              const result = results[index]!;
              // A flag that didn't load shows as a plain disc in its power's colour.
              const face =
                result.status === 'fulfilled'
                  ? { map: result.value }
                  : { color: PIECE_FINISH[power].color };
              return [power, new MeshStandardMaterial({ ...face, roughness: 0.6 })];
            }),
          ) as Record<Power, MeshStandardMaterial>,
        );
        invalidate();
      },
    );
    return () => {
      cancelled = true;
    };
  }, [anisotropy, invalidate]);

  useEffect(
    () => () => {
      Object.values(faces ?? {}).forEach((material) => {
        material.map?.dispose();
        material.dispose();
      });
    },
    [faces],
  );

  return faces;
}

async function drawFace(url: string, anisotropy: number): Promise<CanvasTexture> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = FACE_PX;
  canvas.height = FACE_PX;
  const context = canvas.getContext('2d')!;
  // The flags are square, and some have no intrinsic size for Firefox to report.
  context.drawImage(image, 0, 0, FACE_PX, FACE_PX);
  const rim = context.createRadialGradient(
    FACE_PX / 2,
    FACE_PX / 2,
    FACE_PX * 0.3,
    FACE_PX / 2,
    FACE_PX / 2,
    FACE_PX / 2,
  );
  rim.addColorStop(0, 'rgb(0 0 0 / 0)');
  rim.addColorStop(1, 'rgb(0 0 0 / 0.55)');
  context.fillStyle = rim;
  context.fillRect(0, 0, FACE_PX, FACE_PX);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = anisotropy;
  return texture;
}
