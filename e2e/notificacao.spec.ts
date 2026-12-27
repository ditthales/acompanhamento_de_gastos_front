/// <reference lib="dom" />
/// <reference lib="webworker" />
import { expect, test } from '@playwright/test';
import { button, field, newUser } from './helpers';

test('a notificação vira um aviso e, no toque, abre a tela na janela aberta (FE-158)', async ({
  page,
  context,
}) => {
  const user = newUser();
  await page.goto('/cadastro');
  await field(page, 'Nome').fill(user.name);
  await field(page, 'E-mail').fill(user.email);
  await field(page, 'Senha').fill(user.password);
  await field(page, 'Confirmar senha').fill(user.password);
  await button(page, 'Criar conta').click();
  await expect(page).toHaveURL(/\/bem-vindo$/);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  const { origin } = new URL(page.url());

  // O Chrome sem janela não mostra notificações nem fala com o serviço de envio. O resto é o service worker
  // de verdade: recebe a mensagem, diz o que mostraria e abre a tela na janela.
  const worker = context.serviceWorkers()[0]!;
  const push = (data: string) =>
    worker.evaluate(async (text) => {
      const scope = self as unknown as ServiceWorkerGlobalScope;
      return new Promise<{ title: string; body?: string; data: unknown }>((resolve) => {
        scope.registration.showNotification = (title, options) => {
          resolve({ title, body: options?.body, data: options?.data as unknown });
          return Promise.resolve();
        };
        scope.dispatchEvent(new PushEvent('push', { data: text }));
      });
    }, data);

  const url = `${origin}/pessoas`;
  const notification = { title: 'Condomínio vence hoje', body: 'Toque para ver.', navigate: url };
  expect(await push(JSON.stringify({ web_push: 8030, notification }))).toEqual({
    title: 'Condomínio vence hoje',
    body: 'Toque para ver.',
    data: { url },
  });
  expect(await push('isto não é JSON')).toMatchObject({ title: 'Tudo Acertado' });

  await worker.evaluate((address) => {
    const event = new ExtendableEvent('notificationclick');
    const tapped = { data: { url: address }, close: () => undefined };
    self.dispatchEvent(Object.assign(event, { notification: tapped }));
  }, url);
  await expect(page).toHaveURL(/\/pessoas$/);
});
