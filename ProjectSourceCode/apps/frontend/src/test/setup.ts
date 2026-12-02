// The app's stylesheet, so components lay out (and stack overlays) as they do for players.
import '../index.css';

import { afterAll, afterEach, beforeAll } from 'vitest';

import { worker } from './msw';

beforeAll(async () => {
  await worker.start({ quiet: true, onUnhandledFrame: 'error' });
});

afterEach(() => {
  worker.resetHandlers();
});

afterAll(() => {
  worker.stop();
});
