import type { BoardState } from '@diplomacy/contracts';
import { http, HttpResponse, passthrough } from 'msw';
import { useState } from 'react';
import { beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { worker } from '../../test/msw';
import { renderWithProviders } from '../../test/render';
import { useZoomPan } from './hooks/useZoomPan';
import { MapCanvas } from './MapCanvas';
import savedPositions from './piece-positions.json';
import { forgetModels } from './three/models';

const webgl = vi.hoisted(() => ({ supported: false }));
vi.mock('./webgl.ts', () => ({ supportsWebGL: () => webgl.supported }));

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
    webgl.supported = false;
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
});

describe('MapCanvas pieces', () => {
  // Loaded models stay cached for the page, as they do between visits to the board.
  beforeEach(forgetModels);

  test('keeps the 3D pieces up while the pointer moves over the map', async () => {
    webgl.supported = true;
    let modelRequests = 0;
    worker.use(
      http.get('/models/:file', () => {
        modelRequests += 1;
        return passthrough();
      }),
    );
    await renderWithProviders(<Board />);
    // Hidden while the models load.
    await expect.poll(() => modelRequests).toBe(2);
    await expect.poll(() => document.querySelector('canvas')?.checkVisibility()).toBe(true);

    let hiddenFrames = 0;
    let watching = true;
    const watch = () => {
      if (!document.querySelector('canvas')?.checkVisibility()) {
        hiddenFrames += 1;
      }
      if (watching) {
        requestAnimationFrame(watch);
      }
    };
    requestAnimationFrame(watch);
    // Events rather than real hovers: on a slow runner each hover waits on frames drawn in software.
    let previous: Element | null = null;
    for (const id of ['bur', 'par', 'pic', 'bel', 'hol', 'ruh', 'mun', 'bur']) {
      const province = document.querySelector(`path#${id}`)!;
      if (previous) {
        previous.dispatchEvent(
          new MouseEvent('mouseout', { bubbles: true, relatedTarget: province }),
        );
      } else {
        province.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      }
      previous = province;
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    watching = false;

    expect(hiddenFrames).toBe(0);
    expect(modelRequests).toBe(2);
  });

  test('without WebGL, draws flat pieces with dislodged ones on their side', async () => {
    webgl.supported = false;
    await renderWithProviders(<Board />);

    await expect.poll(() => document.querySelectorAll('.flat-piece').length).toBe(3);
    expect(document.querySelector('canvas')).toBeNull();
    const fallen = [...document.querySelectorAll('.flat-piece')].at(-1)!;
    const { angle = 0 } = (savedPositions as Record<string, { dislodged: { angle?: number } }>).mun!
      .dislodged;
    expect(fallen.getAttribute('transform')).toContain(`rotate(${angle + 90})`);
    expect(fallen.getAttribute('style')).toContain('--piece-color: #4b4f57');
  });

  test('falls back to flat pieces when the 3D models fail to load, and retries on the next visit', async () => {
    webgl.supported = true;
    worker.use(http.get('/models/:file', () => new HttpResponse(null, { status: 404 })));
    // The 3D renderer reports errors its own boundary caught as if they were uncaught.
    const reportError = vi.fn();
    vi.stubGlobal('reportError', reportError);
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    await renderWithProviders(<Revisitable />);

    await expect.poll(() => document.querySelectorAll('.flat-piece').length).toBe(3);
    expect(document.querySelector('canvas')).toBeNull();
    expect(reportError.mock.calls.map(([error]) => String(error))).toContainEqual(
      expect.stringContaining('Could not load /models/'),
    );

    let modelRequests = 0;
    worker.use(
      http.get('/models/:file', () => {
        modelRequests += 1;
        return passthrough();
      }),
    );
    await page.getByRole('button', { name: 'Visit again' }).click();
    await expect.poll(() => modelRequests).toBe(2);
    await expect.poll(() => document.querySelector('canvas')?.checkVisibility()).toBe(true);
    expect(document.querySelectorAll('.flat-piece')).toHaveLength(0);
  });
});

function Revisitable() {
  const [visit, setVisit] = useState(0);
  return (
    <>
      <button type="button" onClick={() => setVisit(visit + 1)}>
        Visit again
      </button>
      <Board key={visit} />
    </>
  );
}

function Board({ onSelectProvince }: { onSelectProvince?: (id: string) => void }) {
  const zoomPan = useZoomPan();
  return (
    <div className="relative" style={{ width: 600, aspectRatio: '2120 / 1427' }}>
      <MapCanvas zoomPan={zoomPan} board={board} onSelectProvince={onSelectProvince} />
    </div>
  );
}
