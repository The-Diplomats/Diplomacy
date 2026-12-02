// The app's stylesheet, so components lay out (and stack overlays) as they do for players.
import '../index.css';

import type {} from '@vitest/browser-playwright';
import { toast } from 'sonner';
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import { cdp } from 'vitest/browser';
import { cleanup } from 'vitest-browser-react';

import type { useLayerToggles as UseLayerToggles } from '../features/map/hooks/useLayerToggles.ts';
import { worker } from './msw';

// The 3D pieces and the map's SVG filters are drawn in software on CI's runners, where a test that
// mounts them takes several times longer; tests get the flat pieces and a plain map instead.
vi.mock('../features/map/webgl.ts', () => ({ supportsWebGL: () => false }));
vi.mock('../features/map/hooks/useLayerToggles.ts', async (importOriginal) => {
  const original = await importOriginal<{ useLayerToggles: typeof UseLayerToggles }>();
  // The same object for the same toggles, as the real hook gives, so memoized layers stay put.
  const withoutFilters = new WeakMap<object, ReturnType<typeof UseLayerToggles>>();
  return {
    useLayerToggles: () => {
      const toggles = original.useLayerToggles();
      let result = withoutFilters.get(toggles);
      if (!result) {
        result = { ...toggles, noise: false, watercolor: false, vignette: false };
        withoutFilters.set(toggles, result);
      }
      return result;
    },
  };
});

const SETTLE_TIMEOUT_MS = 2_000;
const TEST_RUN_HEADER = 'x-test-run';

// MSW's "error" strategy only fails the request, and the app may handle that like any other error.
const unhandledServerRequests: string[] = [];
const pendingFetches = new Set<Promise<Response>>();
let testRun = 0;

beforeAll(async () => {
  // Tilt, zoom and toasts jump straight to their end state, so tests don't wait out animations.
  await cdp().send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  // VITE_SLOW_CPU=4 slows this page down to roughly CI's 2-core runners, without loading the machine.
  if (import.meta.env.VITE_SLOW_CPU) {
    await cdp().send('Emulation.setCPUThrottlingRate', {
      rate: Number(import.meta.env.VITE_SLOW_CPU),
    });
  }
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
