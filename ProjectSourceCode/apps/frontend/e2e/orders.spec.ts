import { expect, type Page, test } from '@playwright/test';

import { signIn } from './env';

// The `e2e-game` scenario's game, where the e2e user plays France in Spring 1901.
const ACTIVE_GAME_ID = '3f6c2a1e-8d4b-4f0a-9c7e-0e2e00000103';

// Both change the same player in the same game, and saving an order takes back a ready.
test.describe.configure({ mode: 'serial' });

test('orders a unit by clicking the map, and the order is saved', async ({ page }) => {
  await signIn(page);
  await page.goto(`/game/${ACTIVE_GAME_ID}`);
  await expect(page.getByText('Spring 1901')).toBeVisible();
  await page.getByRole('button', { name: 'Expand orders' }).click();
  const paris = page.getByRole('listitem').filter({ hasText: 'Army in Paris' });

  try {
    await page.locator('path#par').click();
    await page.getByRole('button', { name: 'Move', exact: true }).click();
    // The order shows before it is saved, so the reload waits for the save.
    await Promise.all([savedOrders(page), page.locator('path#bur').click()]);
    await expect(paris).toContainText('moves to Burgundy');

    await page.reload();
    await expect(page.getByText('Spring 1901')).toBeVisible();
    await page.getByRole('button', { name: 'Expand orders' }).click();
    await expect(paris).toContainText('moves to Burgundy');
  } finally {
    // Leaves the shared game as seeded, for the next run against the same environment.
    await clearOrder(page, 'par');
  }
  await expect(paris).toContainText('No order (holds)');
});

test('marks ready, stays ready across a reload, and takes it back', async ({ page }) => {
  await signIn(page);
  await page.goto(`/game/${ACTIVE_GAME_ID}`);
  const toggle = page.getByRole('button', { name: /^Ready/ });

  try {
    // The toggle flips before the server answers, so the reload waits for the answer.
    await Promise.all([savedReadiness(page, 'POST'), toggle.click()]);
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  } finally {
    // Leaves the shared game as seeded, for the next run against the same environment.
    if ((await toggle.getAttribute('aria-pressed')) === 'true') {
      await Promise.all([savedReadiness(page, 'DELETE'), toggle.click()]);
    }
  }
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
});

async function clearOrder(page: Page, province: string): Promise<void> {
  await page.locator(`path#${province}`).click();
  await expect(page.getByRole('button', { name: 'Hold', exact: true })).toBeVisible();
  const clear = page.getByRole('button', { name: 'Clear' });
  if (await clear.isVisible()) {
    await Promise.all([savedOrders(page), clear.click()]);
  }
}

function savedReadiness(page: Page, method: 'POST' | 'DELETE') {
  return page.waitForResponse(
    (response) =>
      response.ok() &&
      response.request().method() === method &&
      new URL(response.url()).pathname.endsWith('/ready'),
  );
}

function savedOrders(page: Page) {
  return page.waitForResponse(
    (response) =>
      response.ok() &&
      response.request().method() === 'PUT' &&
      new URL(response.url()).pathname.endsWith('/orders'),
  );
}
