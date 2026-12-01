// Loads .env into process.env before vitest starts (dev uses `tsx --env-file`;
// tests go through vitest's own runner so we load it here explicitly).
import 'dotenv/config';

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['./src/**/*.test.{ts,tsx}'],
    // Integration tests: real Postgres, scrypt sign-ups and a spec compile on each file's first
    // request, several files at once on a 4-core CI runner. Vitest's 5 s default is sized for unit
    // tests; this still catches a hung test.
    testTimeout: 15_000,
  },
});
