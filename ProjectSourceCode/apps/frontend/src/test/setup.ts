// The app's stylesheet, so components lay out (and stack overlays) as they do for players.
import '../index.css';

import { toast } from 'sonner';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { cleanup } from 'vitest-browser-react';

import { worker } from './msw';

const SETTLE_TIMEOUT_MS = 2_000;

// MSW's "error" strategy only fails the request, and the app may handle that like any other error.
const unhandledApiRequests: string[] = [];
const inFlight = new Set<string>();

beforeAll(async () => {
  worker.events.on('request:start', ({ requestId }) => inFlight.add(requestId));
  worker.events.on('request:end', ({ requestId }) => inFlight.delete(requestId));
  worker.events.on('request:unhandled', ({ request }) => {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      unhandledApiRequests.push(`${request.method} ${url.pathname}${url.search}`);
    }
  });
  await worker.start({ quiet: true, onUnhandledFrame: 'error' });
});

afterEach(async () => {
  // vitest-browser-react would only unmount before the next test.
  await cleanup();
  // Requests already sent still need this test's handlers.
  await requestsSettled();
  worker.resetHandlers();
  // Sonner replays undismissed toasts to the next test's Toaster.
  toast.dismiss();
  const missed = unhandledApiRequests.splice(0);
  if (missed.length > 0) {
    throw new Error(`No handler for: ${missed.join(', ')}`);
  }
});

afterAll(() => {
  worker.stop();
});

async function requestsSettled(): Promise<void> {
  const deadline = Date.now() + SETTLE_TIMEOUT_MS;
  while (inFlight.size > 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
