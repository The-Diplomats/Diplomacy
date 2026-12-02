import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-react';

import { makePhase } from '../../../test/msw';
import { ProvincePopover } from './ProvincePopover';

describe('ProvincePopover', () => {
  test('heads the card with the full name, then the code and who holds it', async () => {
    const board = makePhase().boardState;
    const view = await render(
      <div className="relative h-96 w-96">
        <ProvincePopover provinceId="lvp" board={board} x={200} y={300} onClose={() => {}} />
      </div>,
    );

    await expect.element(view.getByText('Liverpool')).toBeVisible();
    await expect.element(view.getByText('LVP · Supply centre of England')).toBeVisible();
  });

  test('says an unowned centre is unowned, and what kind of province the rest are', async () => {
    const board = makePhase().boardState;
    const belgium = await render(
      <ProvincePopover provinceId="bel" board={board} x={0} y={0} onClose={() => {}} />,
    );
    await expect.element(belgium.getByText('BEL · Unowned supply centre')).toBeInTheDocument();
    await belgium.unmount();

    const clyde = await render(
      <ProvincePopover provinceId="cly" board={board} x={0} y={0} onClose={() => {}} />,
    );
    await expect.element(clyde.getByText('CLY · Coastal')).toBeInTheDocument();
  });

  test("doesn't call a centre unowned before the board has loaded", async () => {
    const view = await render(<ProvincePopover provinceId="lvp" x={0} y={0} onClose={() => {}} />);
    await expect
      .element(view.getByText('LVP · Supply centre', { exact: true }))
      .toBeInTheDocument();
  });
});
