import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-react';

import { makePhase } from '../../../test/msw';
import { createHoverStore } from '../hover';
import { ProvinceInfoPill } from './ProvinceInfoPill';

describe('ProvinceInfoPill', () => {
  test('names the hovered province, else the selected one', async () => {
    const hover = createHoverStore();
    const view = await render(
      <ProvinceInfoPill hover={hover} selectedProvinceId="lvp" board={makePhase().boardState} />,
    );
    await expect.element(view.getByText('Liverpool')).toBeVisible();
    await expect.element(view.getByText('LVP')).toBeVisible();

    hover.set('stp');
    await expect.element(view.getByText('St. Petersburg')).toBeVisible();
    hover.set(null);
    await expect.element(view.getByText('Liverpool')).toBeVisible();
  });
});
