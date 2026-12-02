import { http, HttpResponse } from 'msw';
import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';

import { problemResponse, signedIn, testUser, worker } from '../../../test/msw';
import { renderWithProviders } from '../../../test/render';
import { ChatDrawer } from './ChatDrawer';

const GAME_ID = '00000000-0000-4000-8000-0000000000aa';

describe('ChatDrawer', () => {
  test("shows why a message wasn't sent, such as the chat rate limit", async () => {
    worker.use(
      signedIn(),
      http.get('/api/games/:gameId/players', () =>
        HttpResponse.json({
          players: [
            {
              id: crypto.randomUUID(),
              userId: testUser.id,
              username: testUser.username,
              power: 'england',
              isAi: false,
              afkCounter: 0,
              locked: false,
            },
          ],
        }),
      ),
      http.get('/api/games/:gameId/messages', () => HttpResponse.json({ messages: [] })),
      http.post('/api/games/:gameId/messages', () =>
        problemResponse(429, 'You are sending messages too fast. Wait a moment and try again.'),
      ),
    );
    await renderWithProviders(
      <ChatDrawer
        participantId={null}
        view="thread"
        unreadByConversation={{}}
        onOpenConversation={() => {}}
        onShowList={() => {}}
        onClose={() => {}}
      />,
      { route: `/game/${GAME_ID}`, path: '/game/:id' },
    );

    await page.getByLabelText('Message').fill('hello');
    await page.getByRole('button', { name: 'Send' }).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('You are sending messages too fast. Wait a moment and try again.');
    await expect.element(page.getByLabelText('Message')).toHaveValue('hello');
  });
});
