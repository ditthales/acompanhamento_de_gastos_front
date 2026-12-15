import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { msw } from 'msw/vite';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const useMocks = env.VITE_USE_MOCKS === 'true';
  const proxyTarget = env.API_PROXY_TARGET;

  return {
    // O worker do MSW só é servido (e copiado para dist/) quando os mocks estão ligados.
    plugins: [react(), ...(useMocks ? [msw({ mode: 'worker-only' })] : [])],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    server: proxyTarget
      ? {
          // App e API na mesma origem em desenvolvimento: o cookie de refresh é
          // SameSite=Strict; Path=/v1/auth (BE-013).
          proxy: {
            '/v1': { target: proxyTarget, changeOrigin: true },
            '/health': { target: proxyTarget, changeOrigin: true },
          },
        }
      : undefined,
  };
});
