import type { OrderInput, Power } from '@diplomacy/contracts';

import type { PiecePositions, Point } from '../positions.ts';
import { PIECE_FINISH } from '../three/style.ts';

const WIDTH = 4;
const OUTLINE = '#fff8e8';
const HEAD_LENGTH = 14;
const HEAD_WIDTH = 12;
const HOLD_RADIUS = 22;

export type DrawnOrder = { order: OrderInput; power: Power };

type Props = {
  orders: readonly DrawnOrder[];
  positions: PiecePositions;
};

/** Orders drawn flat on the board between unit spots, in each power's colour. */
export function OrderArrows({ orders, positions }: Props) {
  const placement = (location: string) =>
    positions[location] ?? positions[location.split('/')[0] ?? location];
  const spot = (location: string): Point | undefined => placement(location)?.unit;

  return (
    <g pointerEvents="none">
      {orders.map(({ order, power }) => {
        const color = PIECE_FINISH[power].color;
        // A retreating unit lies at its dislodged spot.
        const from =
          order.action === 'retreat' ? placement(order.unit)?.dislodged : spot(order.unit);
        if (!from) {
          return null;
        }
        const key = `${order.unit}-${order.action}`;
        switch (order.action) {
          case 'move':
          case 'retreat': {
            const to = spot(order.to);
            return to && <Arrow key={key} from={from} to={to} color={color} />;
          }
          case 'support':
          case 'convoy': {
            // Points at the middle of the move it helps, or at the unit it holds in place.
            const helped = order.action === 'support' ? order.supported : order.army;
            const helpedFrom = spot(helped);
            const target = order.to ? spot(order.to) : undefined;
            const end =
              helpedFrom && target ? midpoint(helpedFrom, target) : (helpedFrom ?? undefined);
            return (
              end && (
                <Arrow
                  key={key}
                  from={from}
                  to={end}
                  color={color}
                  dash={order.action === 'support' ? '10 6' : '2 7'}
                  head={order.action === 'support' && order.to !== undefined}
                />
              )
            );
          }
          case 'hold':
            return (
              <g key={key}>
                <circle
                  cx={from.x}
                  cy={from.y}
                  r={HOLD_RADIUS}
                  fill="none"
                  stroke={OUTLINE}
                  strokeWidth={WIDTH + 3}
                />
                <circle
                  cx={from.x}
                  cy={from.y}
                  r={HOLD_RADIUS}
                  fill="none"
                  stroke={color}
                  strokeWidth={WIDTH}
                />
              </g>
            );
          default:
            return null;
        }
      })}
    </g>
  );
}

function Arrow({
  from,
  to,
  color,
  dash,
  head = true,
}: {
  from: Point;
  to: Point;
  color: string;
  dash?: string;
  head?: boolean;
}) {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  if (length < 1) {
    return null;
  }
  const along = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
  // The shaft stops where the head begins, so the head's tip lands on the target.
  const shaftEnd = head ? { x: to.x - along.x * HEAD_LENGTH, y: to.y - along.y * HEAD_LENGTH } : to;
  const across = { x: -along.y * (HEAD_WIDTH / 2), y: along.x * (HEAD_WIDTH / 2) };
  const headPoints = [
    `${to.x},${to.y}`,
    `${shaftEnd.x + across.x},${shaftEnd.y + across.y}`,
    `${shaftEnd.x - across.x},${shaftEnd.y - across.y}`,
  ].join(' ');
  return (
    <g>
      <line
        x1={from.x}
        y1={from.y}
        x2={shaftEnd.x}
        y2={shaftEnd.y}
        stroke={OUTLINE}
        strokeWidth={WIDTH + 3}
        strokeLinecap="round"
        strokeDasharray={dash}
      />
      <line
        x1={from.x}
        y1={from.y}
        x2={shaftEnd.x}
        y2={shaftEnd.y}
        stroke={color}
        strokeWidth={WIDTH}
        strokeLinecap="round"
        strokeDasharray={dash}
      />
      {head && (
        <polygon
          points={headPoints}
          fill={color}
          stroke={OUTLINE}
          strokeWidth={1.5}
          strokeLinejoin="round"
        />
      )}
    </g>
  );
}

function midpoint(start: Point, end: Point): Point {
  return { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
}
