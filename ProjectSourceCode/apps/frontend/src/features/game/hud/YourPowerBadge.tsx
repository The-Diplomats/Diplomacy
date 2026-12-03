import type { Power } from '@diplomacy/contracts';

import { FLAG_URL } from '../../../assets/flags';
import { POWER_NAMES } from '../names';
import { OWN_POWER_ACCENT } from './own-power-accent';

/** The power the player is playing, as a flag; opens that power's details. */
export function YourPowerBadge({ power, onClick }: { power: Power; onClick: () => void }) {
  const label = `You play ${POWER_NAMES[power]}`;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      style={OWN_POWER_ACCENT}
      className="pointer-events-auto h-9 w-9 shrink-0 overflow-hidden rounded-full shadow-lg ring-2 ring-(--own-power) transition hover:ring-4 dark:ring-(--own-power-dark)"
    >
      <img src={FLAG_URL[power]} alt="" draggable={false} className="h-full w-full object-cover" />
    </button>
  );
}
