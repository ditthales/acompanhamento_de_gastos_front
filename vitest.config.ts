import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config.ts';

export default defineConfig((env) =>
  mergeConfig(viteConfig(env), {
    test: {
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.ts'],
      include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts'],
      env: { VITE_API_URL: 'http://api.test', VITE_USE_MOCKS: 'false' },
      testTimeout: 15_000,
      restoreMocks: true,
      unstubEnvs: true,
    },
  }),
);
