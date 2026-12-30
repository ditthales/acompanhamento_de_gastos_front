import { ExpirationPlugin } from 'workbox-expiration';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst } from 'workbox-strategies';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { setBadgeFromWorker } from './lib/app-badge';
import { ownUrl, readBadge, readPush, type OpenMessage } from './lib/push-message';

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

// Os arquivos dos PDFs do extrato e do ciclo, grandes e pouco usados: ficam guardados no primeiro uso. O nome tem hash,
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

self.addEventListener('push', (event) => {
  const payload = event.data?.text();
  const { title, options } = readPush(payload, self.location.origin);
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(title, options),
      setBadgeFromWorker(readBadge(payload)),
    ]),
  );
});

/** Usa a janela já aberta, se houver: a página decide se navega (`NotificationRouting`). */
async function openFromNotification(url: string): Promise<void> {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const client = windows.find((w) => w.visibilityState === 'visible') ?? windows[0];
  if (!client) {
    await self.clients.openWindow(url);
    return;
  }
  // Primeiro o pedido: se o navegador não deixar trazer a janela para a frente, a tela já está certa.
  client.postMessage({ type: 'OPEN_URL', url } satisfies OpenMessage);
  await client.focus();
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { url } = (event.notification.data ?? {}) as { url?: unknown };
  event.waitUntil(openFromNotification(ownUrl(url, self.location.origin)));
});
