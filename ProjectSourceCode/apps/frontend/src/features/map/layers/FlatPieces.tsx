import type { BoardState, Unit } from '@diplomacy/contracts';
import type { CSSProperties } from 'react';

import { ArmyIcon, FleetIcon } from '../../../assets';
import type { PiecePositions, Spot } from '../positions.ts';
import { PIECE_FINISH } from '../three/style.ts';

// The icons ship without a viewBox, so it's given here from their own size.
const ICON = {
  army: { Icon: ArmyIcon, width: 64.79, height: 33.97, drawnWidth: 51 },
  fleet: { Icon: FleetIcon, width: 124.39, height: 29.4, drawnWidth: 72 },
};

type Props = {
  board: BoardState;
  positions: PiecePositions;
};

/** godip's flat unit icons, for browsers without WebGL. */
export function FlatPieces({ board, positions }: Props) {
  return (
    <g pointerEvents="none">
      {board.units.map((unit) => {
        const spot = positions[unit.location]?.unit;
        return spot && <FlatPiece key={`unit-${unit.location}`} unit={unit} at={spot} />;
      })}
      {board.dislodged.map(({ unit }) => {
        const spot = positions[unit.location]?.dislodged;
        return (
          spot && <FlatPiece key={`dislodged-${unit.location}`} unit={unit} at={spot} fallen />
        );
      })}
    </g>
  );
}

function FlatPiece({ unit, at, fallen = false }: { unit: Unit; at: Spot; fallen?: boolean }) {
  const { Icon, width, height, drawnWidth } = ICON[unit.type];
  const drawnHeight = (drawnWidth * height) / width;
  return (
    <g
      className="flat-piece"
      style={{ '--piece-color': PIECE_FINISH[unit.owner].color } as CSSProperties}
      transform={`translate(${at.x} ${at.y}) rotate(${(at.angle ?? 0) + (fallen ? 90 : 0)})`}
    >
      <Icon
        viewBox={`0 0 ${width} ${height}`}
        x={-drawnWidth / 2}
        y={-drawnHeight / 2}
        width={drawnWidth}
        height={drawnHeight}
      />
    </g>
  );
}
