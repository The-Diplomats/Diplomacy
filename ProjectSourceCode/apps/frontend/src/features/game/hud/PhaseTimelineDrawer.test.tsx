import type { PhaseHistoryEntry } from '@diplomacy/contracts';
import { describe, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';

import { PhaseTimelineDrawer } from './PhaseTimelineDrawer';

const resolvedAt = new Date().toISOString();
const phases: PhaseHistoryEntry[] = [
  { id: crypto.randomUUID(), year: 1901, season: 'spring', phaseType: 'movement', resolvedAt },
  { id: crypto.randomUUID(), year: 1901, season: 'fall', phaseType: 'build', resolvedAt },
];

describe('PhaseTimelineDrawer', () => {
  test('lists past phases oldest first, then the one now, and picks one to view', async () => {
    const onSelect = vi.fn();
    const onLoadEarlier = vi.fn();
    const view = await render(
      <PhaseTimelineDrawer
        phases={phases}
        now={{ clock: { year: 1902, season: 'spring', phaseType: 'movement' }, ended: false }}
        selectedId={null}
        onSelect={onSelect}
        hasEarlier
        loadingEarlier={false}
        onLoadEarlier={onLoadEarlier}
      />,
    );

    const tiles = [...view.container.querySelectorAll('button[aria-pressed]')];
    expect(tiles.map((tile) => tile.getAttribute('aria-label'))).toEqual([
      'Spring 1901 Movement',
      'Winter 1901 Builds',
      'Now: Spring 1902 Movement',
    ]);
    expect(tiles.at(-1)?.getAttribute('aria-pressed')).toBe('true');

    await view.getByRole('button', { name: 'Winter 1901 Builds' }).click();
    expect(onSelect).toHaveBeenCalledWith(phases[1]?.id);
    await view.getByRole('button', { name: 'Load earlier' }).click();
    expect(onLoadEarlier).toHaveBeenCalled();
  });

  test("labels an ended game's last tile as its final board", async () => {
    const view = await render(
      <PhaseTimelineDrawer
        phases={phases}
        now={{ clock: { year: 1902, season: 'spring', phaseType: 'movement' }, ended: true }}
        selectedId={phases[0]?.id ?? null}
        onSelect={() => {}}
        hasEarlier={false}
        loadingEarlier={false}
        onLoadEarlier={() => {}}
      />,
    );
    await expect
      .element(view.getByRole('button', { name: 'Final board, 1902' }))
      .toHaveAttribute('aria-pressed', 'false');
    await expect
      .element(view.getByRole('button', { name: 'Load earlier' }))
      .not.toBeInTheDocument();
  });
});
