/// <reference lib="dom" />
import { expect, type Page } from '@playwright/test';
import { watchCsp } from './csp';
import { button, field, newUser, test } from './helpers';

type User = ReturnType<typeof newUser>;

async function signUp(page: Page, user: User) {
  await field(page, 'Nome').fill(user.name);
  await field(page, 'E-mail').fill(user.email);
  await field(page, 'Senha').fill(user.password);
  await field(page, 'Confirmar senha').fill(user.password);
  await button(page, 'Criar conta').click();
  await expect(page).toHaveURL(/\/bem-vindo$/);
}
/** A inicial, no alto da tela, com as duas contas no aparelho. */
const avatar = (page: Page, name: string) => button(page, `Conta de ${name}. Trocar de conta`);

test('duas contas no mesmo navegador: trocar, recarregar e sair de uma, com a API de verdade', async ({
  page,
  context,
}) => {
  const violations = await watchCsp(context);
  const ana = newUser();
  const bia = { ...newUser(), name: 'Bia' };

  await page.goto('/cadastro');
  await signUp(page, ana);

  await test.step('adicionar outra conta', async () => {
    await button(page, 'Conta de Ana').click();
    await page.getByRole('menuitem', { name: 'Adicionar outra conta' }).click();
    await expect(page.getByRole('heading', { name: 'Adicionar conta' })).toBeVisible();
    await page.getByRole('link', { name: 'Criar conta' }).click();
    await signUp(page, bia);
    await expect(avatar(page, 'Bia')).toBeVisible();
  });

  await test.step('trocar em dois toques, sem senha', async () => {
    await avatar(page, 'Bia').click();
    await page.getByRole('menuitem', { name: new RegExp(ana.email) }).click();
    await expect(avatar(page, 'Ana')).toBeVisible();
  });

  await test.step('recarregar mantém a conta; outra aba pode ficar na outra', async () => {
    await page.reload();
    await expect(avatar(page, 'Ana')).toBeVisible();

    const other = await context.newPage();
    await other.goto('/');
    await avatar(other, 'Ana').click();
    await other.getByRole('menuitem', { name: new RegExp(bia.email) }).click();
    await expect(avatar(other, 'Bia')).toBeVisible();
    await page.reload();
    await expect(avatar(page, 'Ana')).toBeVisible();
    await other.close();
  });

  await test.step('o endereço de um aviso abre a conta certa', async () => {
    const id = await page.evaluate(
      () => JSON.parse(sessionStorage.getItem('gastos:account')!) as string,
    );
    await avatar(page, 'Ana').click();
    await page.getByRole('menuitem', { name: new RegExp(bia.email) }).click();
    await expect(avatar(page, 'Bia')).toBeVisible();
    await page.goto(`/configuracoes?conta=${id}`);
    await expect(avatar(page, 'Ana')).toBeVisible();
    await expect(page).toHaveURL(/\/configuracoes$/);
  });

  await test.step('sair de uma mostra a outra, sem entrar sozinho', async () => {
    await avatar(page, 'Ana').click();
    await page.getByRole('menuitem', { name: 'Sair de Ana' }).click();
    await expect(page.getByRole('heading', { name: 'Continuar como' })).toBeVisible();
    const list = page.getByRole('list', { name: 'Continuar como' });
    await expect(list.getByRole('listitem')).toHaveCount(1);
    await list.getByRole('link', { name: new RegExp(bia.email) }).click();
    await expect(button(page, 'Conta de Bia')).toBeVisible();
  });

  expect(violations).toEqual([]);
});
