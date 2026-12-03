import type { CSSProperties } from 'react';

import { FRAME_EDGE_COLOR, FRAME_MIDDLE_COLOR } from '../../map/constants';

/**
 * The board frame's golds, for marking the player's own power: the dark edge reads on a light card,
 * the lighter middle band on a dark one. Use with `text-(--own-power)` and friends.
 */
export const OWN_POWER_ACCENT = {
  '--own-power': FRAME_EDGE_COLOR,
  '--own-power-dark': FRAME_MIDDLE_COLOR,
} as CSSProperties;
