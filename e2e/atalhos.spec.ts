import { expect } from '@playwright/test';
import { field, newUser, test } from './helpers';

test('atalhos e texto compartilhado abrem o lançamento, com a API de verdade (FE-155)', async ({
  page,
}) => {
  const user = newUser();
  await page.goto('/cadastro');
  await field(page, 'Nome').fill(user.name);
  await field(page, 'E-mail').fill(user.email);
  await field(page, 'Senha').fill(user.password);
  await field(page, 'Confirmar senha').fill(user.password);
  await page.getByRole('button', { name: 'Criar conta', exact: true }).click();
  await expect(page).toHaveURL(/\/bem-vindo$/);
  for (let step = 0; step < 3; step += 1) {
    await page.getByRole('button', { name: 'Pular este passo', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Criar ciclo', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Resumo do mês' })).toBeVisible();

  await page.goto('/ir/lancamentos');
  await expect(page).toHaveURL(/\/ciclos\/[^/]+\/lancamentos$/);
  await page.goto(`/compartilhar?text=${encodeURIComponent('Compra: R$ 45,90 em PADARIA')}`);
  const dialog = page.getByRole('dialog', { name: 'Novo lançamento' });
  await expect(field(dialog, 'Valor')).toHaveValue('45,90');
  await expect(field(dialog, 'Descrição')).toHaveValue('Compra: em PADARIA');
  expect(page.url()).not.toContain('PADARIA');
});
