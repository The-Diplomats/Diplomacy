import { playwright } from '@vitest/browser-playwright';
import { defineConfig, mergeConfig } from 'vitest/config';

import viteConfig from './vite.config';

export default mergeConfig(
  viteConfig,
  defineConfig({
    // Pre-bundled up front: a dependency Vite only finds mid-run makes it reload the page, which
    // loads React twice and fails whatever test was running.
    optimizeDeps: {
      include: [
        '@base-ui/react/popover',
        '@react-three/fiber',
        '@tanstack/react-query',
        'msw/browser',
        'next-themes',
        'react',
        'react-dom',
        'react-dom/client',
        'react-router',
        'socket.io-client',
        'sonner',
        'three',
        'three/addons/environments/RoomEnvironment.js',
        'three/addons/loaders/STLLoader.js',
        'three/addons/utils/BufferGeometryUtils.js',
        'vitest-browser-react',
      ],
    },
    test: {
      include: ['./src/**/*.test.{ts,tsx}', './mocks/**/*.test.{ts,tsx}'],
      setupFiles: ['./src/test/setup.ts'],
      browser: {
        enabled: true,
        provider: playwright(),
        instances: [{ browser: 'chromium' }],
        viewport: { width: 1920, height: 1080 },
        headless: true,
      },
      expect: {
        poll: {
          timeout: 10_000,
        },
      },
    },
  }),
);
