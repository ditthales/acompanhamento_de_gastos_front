import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { msw } from 'msw/vite';
import { defineConfig, loadEnv, type Plugin } from 'vite';

/** `version.json` (FE-110): o deploy confere por ele qual commit está no ar. */
function versionFile(version: string): Plugin {
  return {
    name: 'version-file',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: `${JSON.stringify({ version })}\n`,
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const useMocks = env.VITE_USE_MOCKS === 'true';
  const proxyTarget = env.API_PROXY_TARGET;

  return {
    // O worker do MSW só é servido (e copiado para dist/) quando os mocks estão ligados.
    plugins: [
      react(),
      versionFile(env.APP_VERSION || 'dev'),
      ...(useMocks ? [msw({ mode: 'worker-only' })] : []),
    ],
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
