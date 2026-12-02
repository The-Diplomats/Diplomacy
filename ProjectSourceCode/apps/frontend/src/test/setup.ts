// The app's stylesheet, so components lay out (and stack overlays) as they do for players.
import '../index.css';

import { toast } from 'sonner';
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest';
import { cleanup } from 'vitest-browser-react';

import { worker } from './msw';

const SETTLE_TIMEOUT_MS = 2_000;
const TEST_RUN_HEADER = 'x-test-run';

// MSW's "error" strategy only fails the request, and the app may handle that like any other error.
const unhandledServerRequests: string[] = [];
const pendingFetches = new Set<Promise<Response>>();
let testRun = 0;

beforeAll(async () => {
  worker.events.on('request:unhandled', ({ request }) => {
    const url = new URL(request.url);
    // A request cancelled when its test unmounted can still reach MSW during the next test.
    if (!isServerRequest(request) || request.headers.get(TEST_RUN_HEADER) !== `${testRun}`) {
      return;
    }
    unhandledServerRequests.push(`${request.method} ${url.pathname}${url.search}`);
  });
  await worker.start({
    quiet: true,
    // Vite serves the app's own files; API and socket traffic always needs a handler.
    onUnhandledFrame: ({ frame, defaults }) => {
      const request = (frame.data as { request?: unknown }).request;
      if (request instanceof Request && !isServerRequest(request)) {
        return;
      }
      defaults.error();
      throw new Error('No handler for this request');
    },
  });
  trackFetches();
});

beforeEach(() => {
  testRun += 1;
});

afterEach(async () => {
  // vitest-browser-react would only unmount before the next test.
  await cleanup();
  await requestsSettled();
  worker.resetHandlers();
  // Sonner replays undismissed toasts to the next test's Toaster.
  toast.dismiss();
  const missed = unhandledServerRequests.splice(0);
  if (missed.length > 0) {
    throw new Error(`No handler for: ${missed.join(', ')}`);
  }
});

afterAll(() => {
  worker.stop();
});

function isServerRequest(request: Request): boolean {
  const { pathname } = new URL(request.url);
  return pathname.startsWith('/api/') || pathname.startsWith('/socket.io/');
}

function trackFetches(): void {
  const realFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const request = new Request(input, init);
    request.headers.set(TEST_RUN_HEADER, `${testRun}`);
    const response = realFetch(request);
    pendingFetches.add(response);
    const settled = () => pendingFetches.delete(response);
    response.then(settled, settled);
    return response;
  };
}

async function requestsSettled(): Promise<void> {
  const deadline = Date.now() + SETTLE_TIMEOUT_MS;
  while (pendingFetches.size > 0 && Date.now() < deadline) {
    await Promise.race([
      Promise.allSettled(pendingFetches),
      new Promise((resolve) => setTimeout(resolve, deadline - Date.now())),
    ]);
  }
}
