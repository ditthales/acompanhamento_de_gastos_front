/// <reference lib="dom" />
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { watchCsp } from './csp';
import { button, field, newUser, openedFromIcon, openMenu, reads } from './helpers';
import { serveVersions } from './versions';

/** Espera o app inteiro ficar guardado no aparelho. */
const installed = (page: Page) =>
  page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });

test('abre em qualquer tela sem internet e segue sozinho quando ela volta (FE-153)', async ({
  page,
  context,
}) => {
  const violations = await watchCsp(context);
  await page.goto('/entrar');
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  await installed(page);

  await context.setOffline(true);
  for (const path of ['/entrar', '/pessoas', '/cadastros/contas']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: 'Você está sem internet' })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
  }

  await context.setOffline(false);
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible({ timeout: 40_000 });

  // O endereço da versão nunca vem do que está guardado: é por ele que a publicação confere.
  const version = await page.evaluate(async () => {
    const cached = await caches.match('/version.json');
    return { cached: Boolean(cached), status: (await fetch('/version.json')).status };
  });
  expect(version).toEqual({ cached: false, status: 200 });
  expect(violations).toEqual([]);
});

test('no app instalado, o que já foi aberto aparece sem internet (FE-156)', async ({
  page,
  context,
}) => {
  await openedFromIcon(context);
  const user = newUser();
  await page.goto('/cadastro');
  await field(page, 'Nome').fill(user.name);
  await field(page, 'E-mail').fill(user.email);
  await field(page, 'Senha').fill(user.password);
  await field(page, 'Confirmar senha').fill(user.password);
  await button(page, 'Criar conta').click();
  await expect(page).toHaveURL(/\/bem-vindo$/);
  await page.goto('/cadastros/categorias');
  await expect(page.getByText('Mercado').first()).toBeVisible();
  await installed(page);
  // A gravação espera as respostas assentarem.
  await page.waitForTimeout(2_000);

  await context.setOffline(true);
  await page.goto('/cadastros/categorias');
  await expect(page.getByText('Mercado').first()).toBeVisible();
  await expect(page.getByText(/^Dados de hoje/)).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByText(/^Dados de hoje/)).toBeHidden({ timeout: 40_000 });
});

test('lançar sem internet entra uma vez só, mesmo se a resposta se perder (FE-157)', async ({
  page,
  context,
}) => {
  await openedFromIcon(context);
  const user = newUser();
  await page.goto('/cadastro');
  await field(page, 'Nome').fill(user.name);
  await field(page, 'E-mail').fill(user.email);
  await field(page, 'Senha').fill(user.password);
  await field(page, 'Confirmar senha').fill(user.password);
  await button(page, 'Criar conta').click();
  for (let step = 0; step < 3; step += 1) await button(page, 'Pular este passo').click();
  await button(page, 'Criar ciclo').click();
  await expect(page.getByRole('region', { name: 'Resumo do mês' })).toBeVisible();
  await installed(page);
  await page.waitForTimeout(2_500);

  const add = async (description: string, amount: string) => {
    await button(page, 'Novo lançamento').click();
    const dialog = page.getByRole('dialog', { name: 'Novo lançamento' });
    await field(dialog, 'Descrição').fill(description);
    await field(dialog, 'Valor').fill(amount);
    await button(dialog, 'Salvar').click();
    await expect(dialog).toBeHidden();
  };

  // O servidor grava, e a conexão cai antes da resposta.
  const isCreate = /\/v1\/workspaces\/[^/]+\/transactions$/;
  await context.route(isCreate, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    await route.fetch();
    await context.setOffline(true);
    await route.abort();
  });
  await add('Padaria', '12,50');
  await expect(page.getByText('1 lançamento aguardando envio')).toBeVisible();
  await add('Feira', '30');
  await expect(page.getByText('2 lançamentos aguardando envio')).toBeVisible();
  await context.unroute(isCreate);

  // Fechar e abrir ainda sem internet não perde nada.
  await page.reload();
  await expect(page.getByText('2 lançamentos aguardando envio')).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByText('2 lançamentos aguardando envio')).toBeHidden({ timeout: 40_000 });
  await expect(page.getByRole('region', { name: 'Resumo do mês' })).toContainText(
    reads('despesas R$ 42,50'),
  );
  await openMenu(page, 'Lançamentos');
  await expect(page.getByRole('link', { name: /Padaria/ })).toHaveCount(1);
  await expect(page.getByRole('link', { name: /Feira/ })).toHaveCount(1);
});

test.describe('versão nova (FE-153)', () => {
  let app: Awaited<ReturnType<typeof serveVersions>>;
  test.beforeEach(async ({ context }) => {
    app = await serveVersions();
    // Aqui só importa o app: ninguém está na conta.
    await context.route(/\/v1\//, (route) =>
      route.fulfill({
        status: 401,
        headers: {
          'access-control-allow-origin': app.url,
          'access-control-allow-credentials': 'true',
          'access-control-allow-headers': '*, x-requested-with, authorization, content-type',
        },
        json: { error: { code: 'INVALID_REFRESH_TOKEN', message: 'x' } },
      }),
    );
  });
  test.afterEach(() => app.close());

  const open = async (context: BrowserContext) => {
    const page = await context.newPage();
    await page.goto(`${app.url}/entrar`);
    await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
    await installed(page);
    return page;
  };
  const version = (page: Page) => page.evaluate(() => document.documentElement.dataset.version);
  const lookForUpdate = (page: Page) =>
    page.evaluate(async () => {
      await (await navigator.serviceWorker.ready).update();
    });

  test('avisa, só troca quando a pessoa pede e não mexe na outra aba', async ({ context }) => {
    const page = await open(context);
    const other = await open(context);
    await expect(page.getByText('Há uma versão nova')).toBeHidden();
    await field(other, 'E-mail').fill('ana@exemplo.com');

    app.publish();
    await lookForUpdate(page);
    await expect(page.getByText('Há uma versão nova')).toBeVisible();
    await expect(other.getByText('Há uma versão nova')).toBeVisible();
    expect(await version(page)).toBe('1');

    await button(page, 'Atualizar').click();
    await expect.poll(() => version(page).catch(() => null)).toBe('2');
    await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
    await expect(page.getByText('Há uma versão nova')).toBeHidden();

    // A outra aba segue como estava, e atualiza quando quiser.
    expect(await version(other)).toBe('1');
    await expect(field(other, 'E-mail')).toHaveValue('ana@exemplo.com');
    await button(other, 'Atualizar').click();
    await expect.poll(() => version(other).catch(() => null)).toBe('2');
  });

  test('recarregar com a versão nova esperando ainda abre a antiga, inteira', async ({
    context,
  }) => {
    const page = await open(context);
    // Sem outra aba na versão antiga, o navegador já troca ao recarregar.
    await open(context);
    app.publish();
    await lookForUpdate(page);
    await expect(page.getByText('Há uma versão nova')).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
    expect(await version(page)).toBe('1');
    await expect(page.getByText('Há uma versão nova')).toBeVisible();
  });
});
