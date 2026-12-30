import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { msw } from 'msw/vite';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * O que só serve aos PDFs do extrato (FE-137) e do ciclo (FE-178), mais de 1 MB: o `sw.ts` guarda no
 * primeiro uso. `render` é o desenho de cada um e `page`, a base em comum (`lib/pdf/page.ts`), com a fonte.
 * Ao mexer neles, confira no build se os nomes continuam estes.
 */
const PDF_FILES = ['render', 'page', 'html2canvas', 'index.es', 'purify.es'].map(
  (name) => `assets/${name}-*`,
);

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
  const version = env.APP_VERSION || 'dev';

  return {
    // O worker do MSW só é servido (e copiado para dist/) quando os mocks estão ligados.
    plugins: [
      react(),
      versionFile(version),
      ...(useMocks ? [msw({ mode: 'worker-only' })] : []),
      // O app guardado no aparelho (FE-153). O registro e o aviso de versão nova estão em
      // `src/app/app-update.ts`. Para tirar o service worker do ar, veja o README.
      VitePWA({
        // O worker do MSW ocuparia o mesmo lugar.
        disable: useMocks,
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        // O manifesto é o `public/manifest.webmanifest` (FE-150).
        manifest: false,
        injectRegister: false,
        injectManifest: {
          globPatterns: ['index.html', 'assets/**/*.{js,css,woff2}'],
          globIgnores: PDF_FILES,
        },
      }),
    ],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    // Vai junto dos erros enviados ao servidor (FE-115).
    define: { 'import.meta.env.APP_VERSION': JSON.stringify(version) },
    // `hidden`: os mapas existem para ler uma pilha, mas o navegador não os procura. O deploy os guarda
    // no Actions e não os publica.
    build: { sourcemap: 'hidden' },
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
