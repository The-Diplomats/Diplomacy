import type { BoardState } from '@diplomacy/contracts';
import { describe, expect, test, vi } from 'vitest';

import { renderWithProviders } from '../../test/render';
import { useZoomPan } from './hooks/useZoomPan';
import { MapCanvas } from './MapCanvas';
import savedPositions from './piece-positions.json';

const board: BoardState = {
  year: 1901,
  season: 'fall',
  phaseType: 'retreat',
  units: [
    { owner: 'england', type: 'fleet', location: 'nth' },
    { owner: 'france', type: 'army', location: 'bur' },
  ],
  supplyCenters: {},
  dislodged: [{ unit: { owner: 'germany', type: 'army', location: 'mun' }, attackerFrom: 'bur' }],
  standoffs: [],
};

describe('MapCanvas', () => {
  test('selects a clicked province, but not one under the pointer when a drag ends', async () => {
    const onSelectProvince = vi.fn();
    await renderWithProviders(<Board onSelectProvince={onSelectProvince} />);
    await expect.poll(() => document.getElementById('bur')).toBeTruthy();
    const province = document.getElementById('bur')!;
    const { left, top, width, height } = province.getBoundingClientRect();
    const at = { clientX: left + width / 2, clientY: top + height / 2, bubbles: true };

    province.dispatchEvent(new PointerEvent('pointerdown', at));
    province.dispatchEvent(new MouseEvent('click', at));
    expect(onSelectProvince).toHaveBeenCalledWith('bur');

    onSelectProvince.mockClear();
    province.dispatchEvent(new PointerEvent('pointerdown', { ...at, clientX: at.clientX - 30 }));
    province.dispatchEvent(new MouseEvent('click', at));
    expect(onSelectProvince).not.toHaveBeenCalled();
  });

  test('without WebGL, draws flat pieces with dislodged ones on their side', async () => {
    await renderWithProviders(<Board />);

    await expect.poll(() => document.querySelectorAll('.flat-piece').length).toBe(3);
    expect(document.querySelector('canvas')).toBeNull();
    const fallen = [...document.querySelectorAll('.flat-piece')].at(-1)!;
    const { angle = 0 } = (savedPositions as Record<string, { dislodged: { angle?: number } }>).mun!
      .dislodged;
    expect(fallen.getAttribute('transform')).toContain(`rotate(${angle + 90})`);
    expect(fallen.getAttribute('style')).toContain('--piece-color: #4b4f57');
  });
});

function Board({ onSelectProvince }: { onSelectProvince?: (id: string) => void }) {
  const zoomPan = useZoomPan();
  return (
    <div className="relative" style={{ width: 600, aspectRatio: '2120 / 1427' }}>
      <MapCanvas zoomPan={zoomPan} board={board} onSelectProvince={onSelectProvince} />
    </div>
  );
}
