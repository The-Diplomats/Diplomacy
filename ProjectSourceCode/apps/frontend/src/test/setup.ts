// The app's stylesheet, so components lay out (and stack overlays) as they do for players.
import '../index.css';

import { afterAll, afterEach, beforeAll } from 'vitest';

import { worker } from './msw';

// MSW's "error" strategy only fails the request, which the app may handle as a normal error, so
// the test itself fails here.
const unhandledApiRequests: string[] = [];

beforeAll(async () => {
  worker.events.on('request:unhandled', ({ request }) => {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      unhandledApiRequests.push(`${request.method} ${url.pathname}${url.search}`);
    }
  });
  await worker.start({ quiet: true, onUnhandledFrame: 'error' });
});

afterEach(() => {
  worker.resetHandlers();
  const missed = unhandledApiRequests.splice(0);
  if (missed.length > 0) {
    throw new Error(`No handler for: ${missed.join(', ')}`);
  }
});

afterAll(() => {
  worker.stop();
});
