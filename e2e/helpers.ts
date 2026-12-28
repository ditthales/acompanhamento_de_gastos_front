/// <reference lib="dom" />
import {
  expect,
  test as base,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';

/**
 * Sem a sugestão de chave de acesso no campo de e-mail (FE-160). Cada tela de entrar aberta pediria um desafio
 * à API, que aceita 10 por minuto de cada endereço, e todos os testes saem do mesmo. No aparelho de mentira,
 * ela ainda responderia sozinha, antes do toque no botão.
 */
export const test = base.extend({
  context: async ({ context }, use) => {
    await context.addInitScript(() => {
      if ('PublicKeyCredential' in window) {
        PublicKeyCredential.isConditionalMediationAvailable = () => Promise.resolve(false);
      }
    });
    await use(context);
  },
});

/** Conta nova a cada execução: o teste não depende do que já existe no banco. */
export function newUser() {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return { name: 'Ana', email: `e2e-${id}@exemplo.com`, password: 'senha-de-teste-123' };
}

export const button = (scope: Page | Locator, name: string | RegExp) =>
  scope.getByRole('button', { name, exact: true });

export const field = (scope: Page | Locator, name: string | RegExp) =>
  scope.getByRole('textbox', { name, exact: true });

/**
 * Preenche e envia o cadastro, já aberto. A API aceita 10 por minuto de cada endereço, e a suíte, que sai toda
 * do mesmo, passa disso: quando ela recusa, espera o que ela pedir e envia de novo.
 */
export async function signUp(page: Page, user: ReturnType<typeof newUser>) {
  await field(page, 'Nome').fill(user.name);
  await field(page, 'E-mail').fill(user.email);
  await field(page, 'Senha').fill(user.password);
  await field(page, 'Confirmar senha').fill(user.password);
  const submit = async () => {
    const answer = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' && response.url().endsWith('/v1/auth/register'),
    );
    await button(page, 'Criar conta').click();
    return answer;
  };
  let answer = await submit();
  // Outros testes também esperam o mesmo minuto virar: a vaga pode acabar de novo.
  for (let turn = 0; answer.status() === 429 && turn < 2; turn += 1) {
    const wait = (Number(answer.headers()['retry-after'] ?? 60) + 1) * 1_000;
    base.setTimeout(base.info().timeout + wait);
    await page.waitForTimeout(wait);
    answer = await submit();
  }
  await expect(page).toHaveURL(/\/bem-vindo$/);
}

/** Menu da tela: lateral no computador; no celular, embaixo, com o resto em "Mais". */
export async function openMenu(page: Page, item: string) {
  const link = page.getByRole('navigation').getByRole('link', { name: item, exact: true });
  const more = button(page, 'Mais');
  await expect(link.or(more).first()).toBeVisible();
  if (await link.isVisible()) return link.click();
  await more.click();
  await page.getByRole('menuitem', { name: item, exact: true }).click();
}

/** Escolhe uma opção num campo de seleção do Mantine. */
export async function pick(page: Page, scope: Locator, label: string, option: string) {
  await scope.getByRole('combobox', { name: label, exact: true }).click();
  await page.getByRole('option', { name: option }).click();
}

/** Texto como se lê na tela, sem depender do espaço do `R$` nem da separação entre as colunas. */
export const reads = (text: string) =>
  new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll(' ', '\\s*'));

/** Como quem abriu pelo ícone da tela inicial: o navegador do teste não tem como fazer isso. */
export const openedFromIcon = (context: BrowserContext) =>
  context.addInitScript(() => {
    const original = window.matchMedia.bind(window);
    window.matchMedia = (query) =>
      query === '(display-mode: standalone)'
        ? Object.assign(new EventTarget(), { matches: true, media: query } as MediaQueryList)
        : original(query);
  });
