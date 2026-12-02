import { describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { renderWithProviders } from '../../../test/render';
import { ZoomControls } from '../../game/hud/ZoomControls';
import { MapCanvas } from '../MapCanvas';
import { useTilt } from './useTilt';
import { useZoomPan } from './useZoomPan';

describe('useTilt', () => {
  test('steps with Shift+Up/Down, but not while typing', async () => {
    await renderBoard();
    await expect.poll(boardAngle).toBe(0);

    await userEvent.keyboard('{Shift>}{ArrowUp}{ArrowUp}{/Shift}');
    await expect.poll(boardAngle).toBe(20);
    await userEvent.keyboard('{Shift>}{ArrowDown}{/Shift}');
    await expect.poll(boardAngle).toBe(10);

    await userEvent.keyboard('{Control>}{Shift>}{ArrowUp}{/Shift}{/Control}');
    await page.getByLabelText('Message').click();
    await userEvent.keyboard('{Shift>}{ArrowUp}{/Shift}');
    expect(boardAngle()).toBe(10);
  });

  test('the buttons step the tilt up to its limit, and the toggle snaps flat and back', async () => {
    await renderBoard();
    const toggle = page.getByRole('button', { name: 'Tilt the board' });
    await expect.element(toggle).toHaveAttribute('aria-pressed', 'false');

    await toggle.click();
    await expect.poll(boardAngle).toBe(55);
    await expect.element(toggle).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Tilt more' }).click();
    await expect.poll(boardAngle).toBe(60);
    await expect.element(page.getByRole('button', { name: 'Tilt more' })).toBeDisabled();

    await toggle.click();
    await expect.poll(boardAngle).toBe(0);
    await expect.element(page.getByRole('button', { name: 'Tilt less' })).toBeDisabled();
  });

  test('keeps the provinces under the pointer when tilted', async () => {
    await renderBoard();
    await page.getByRole('button', { name: 'Tilt the board' }).click();
    await expect.poll(boardAngle).toBe(55);
    await expect.poll(() => document.getElementById('mun')).toBeTruthy();

    const board = document
      .querySelector<SVGPathElement>('path#mun')!
      .ownerSVGElement!.getBoundingClientRect();
    const column = board.left + board.width / 2;
    const wrappers = [...document.querySelectorAll<HTMLElement>('div')].filter((element) =>
      /^(rotateX|translate)\(/.test(element.style.transform),
    );
    const hitWrappers: number[] = [];
    for (let y = Math.ceil(board.top); y < board.bottom; y += 1) {
      const hit = document.elementFromPoint(column, y);
      if (hit instanceof HTMLElement && wrappers.includes(hit)) {
        hitWrappers.push(y);
      }
    }
    expect(hitWrappers).toEqual([]);
  });
});

function Board() {
  const zoomPan = useZoomPan();
  const tilt = useTilt({ keyboard: true });
  return (
    <div className="flex items-start gap-4">
      <div className="flex flex-col items-start gap-2">
        <ZoomControls tilt={tilt} />
        <input aria-label="Message" />
      </div>
      <div className="relative" style={{ width: 600, aspectRatio: '2120 / 1427' }}>
        <MapCanvas zoomPan={zoomPan} tilt={tilt} />
      </div>
    </div>
  );
}

function renderBoard() {
  return renderWithProviders(<Board />);
}

function boardAngle(): number | null {
  const tilted = [...document.querySelectorAll<HTMLElement>('div')].find((element) =>
    element.style.transform.startsWith('rotateX('),
  );
  const match = tilted?.style.transform.match(/rotateX\(([\d.]+)deg\)/);
  return match ? Number(match[1]) : null;
}
