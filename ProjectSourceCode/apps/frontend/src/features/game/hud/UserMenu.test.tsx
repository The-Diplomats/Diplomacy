import { http, HttpResponse } from 'msw';
import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';

import { signedIn, worker } from '../../../test/msw';
import { renderWithProviders } from '../../../test/render';
import { AuthGate } from '../../auth/AuthGate';
import { UserMenu } from './UserMenu';

describe('UserMenu', () => {
  test("signing out on a game page doesn't send the next sign-in back into that game", async () => {
    worker.use(
      signedIn(),
      http.post('/api/auth/logout', () => new HttpResponse(null, { status: 204 })),
    );
    await renderWithProviders(
      <AuthGate>
        <UserMenu />
      </AuthGate>,
      { route: '/game/2901b017-bd3a-48f9-ade4-3a156345b580', path: '/game/:id' },
    );

    await page.getByRole('button', { name: 'User menu' }).click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();

    await expect.element(page.getByText('Now at /auth/login', { exact: true })).toBeVisible();
  });
});
