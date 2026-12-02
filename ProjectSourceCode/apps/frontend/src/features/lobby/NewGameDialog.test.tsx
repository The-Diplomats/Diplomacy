import type { CreateGameRequest } from '@diplomacy/contracts';
import { http, HttpResponse } from 'msw';
import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';

import { makeGame, problemResponse, worker } from '../../test/msw';
import { renderWithProviders } from '../../test/render';
import { NewGameDialog } from './NewGameDialog';

describe('NewGameDialog', () => {
  test('creates a private game and opens it', async () => {
    let sent: CreateGameRequest | undefined;
    const created = makeGame({ name: 'Spring Offensive', private: true });
    worker.use(
      http.post('/api/games', async ({ request }) => {
        sent = (await request.json()) as CreateGameRequest;
        return HttpResponse.json(created, { status: 201 });
      }),
    );
    await renderWithProviders(<NewGameDialog />);

    await page.getByRole('button', { name: 'New game' }).click();
    await page.getByLabelText('Name').fill('  Spring Offensive  ');
    await page.getByRole('checkbox').click();
    await page.getByRole('button', { name: 'Create game' }).click();

    await expect.element(page.getByText(`Game page ${created.id}`)).toBeVisible();
    expect(sent).toEqual({ name: 'Spring Offensive', private: true });
  });

  test("keeps the dialog open with the server's reason when creating fails", async () => {
    worker.use(http.post('/api/games', () => problemResponse(400, 'Game name cannot be blank.')));
    await renderWithProviders(<NewGameDialog />);

    await page.getByRole('button', { name: 'New game' }).click();
    await page.getByLabelText('Name').fill('x');
    await page.getByRole('button', { name: 'Create game' }).click();

    await expect.element(page.getByText('Game name cannot be blank.')).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Create game' })).toBeVisible();
  });
});
