import type { JoinByCodeRequest } from '@diplomacy/contracts';
import { http, HttpResponse } from 'msw';
import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';

import { makeGame, problemResponse, worker } from '../../test/msw';
import { renderWithProviders } from '../../test/render';
import { JoinByCodeForm } from './JoinByCodeForm';

describe('JoinByCodeForm', () => {
  test('joins the game behind the code and opens it', async () => {
    let sent: JoinByCodeRequest | undefined;
    const game = makeGame({ private: true });
    worker.use(
      http.post('/api/games/join', async ({ request }) => {
        sent = (await request.json()) as JoinByCodeRequest;
        return HttpResponse.json({ game, players: [] });
      }),
    );
    await renderWithProviders(<JoinByCodeForm />);

    await page.getByLabelText('Invite code').fill('treaty22');
    await page.getByRole('button', { name: 'Join' }).click();

    await expect.element(page.getByText(`Game page ${game.id}`)).toBeVisible();
    expect(sent).toEqual({ inviteCode: 'treaty22' });
  });

  test("shows the server's reason for a code that matches nothing", async () => {
    worker.use(
      http.post('/api/games/join', () => problemResponse(404, 'No game has that invite code.')),
    );
    await renderWithProviders(<JoinByCodeForm />);

    await page.getByLabelText('Invite code').fill('NOSUCHGM');
    await page.getByRole('button', { name: 'Join' }).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('No game has that invite code.');
  });
});
