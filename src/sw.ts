import { ExpirationPlugin } from 'workbox-expiration';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst } from 'workbox-strategies';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';

/**
 * Guarda o app no aparelho (FE-153): só os arquivos do build. Nenhuma rota responde pela API, então nenhum
 * dado financeiro passa por aqui.
 */
declare const self: ServiceWorkerGlobalScope;

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// Qualquer tela abre pelo `index.html` guardado. Endereço de arquivo (`/version.json`) e da API, não.
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('/index.html'), {
    denylist: [/^\/v1\//, /^\/health$/, /\.[a-z0-9]+$/i],
  }),
);

// Os arquivos do PDF do extrato, grandes e pouco usados: ficam guardados no primeiro uso. O nome tem hash,
// então o que está guardado nunca fica velho.
registerRoute(
  ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/assets/'),
  new CacheFirst({
    cacheName: 'arquivos-do-pdf',
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      new ExpirationPlugin({ maxEntries: 20 }),
    ],
  }),
);

// A versão nova espera a pessoa tocar em "Atualizar" (`src/app/app-update.ts`).
self.addEventListener('message', (event) => {
  if ((event.data as { type?: string } | null)?.type === 'SKIP_WAITING') void self.skipWaiting();
});
