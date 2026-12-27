/// <reference lib="dom" />
import { expect, test } from '@playwright/test';
import { watchCsp } from './csp';
import { button, field, newUser } from './helpers';

test('criar a chave de acesso, sair, entrar com ela e apagar, com a API de verdade', async ({
  page,
  context,
}) => {
  const violations = await watchCsp(context);
  // Um aparelho de mentira, com biometria, que assina de verdade.
  const devtools = await context.newCDPSession(page);
  await devtools.send('WebAuthn.enable');
  const { authenticatorId } = await devtools.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  /** A pessoa responde à janela do sistema, ou não é reconhecida. */
  const recognizes = (isUserVerified: boolean) =>
    devtools.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified });
  // A sugestão do campo de e-mail responderia sozinha neste aparelho, antes do toque no botão.
  await context.addInitScript(() => {
    PublicKeyCredential.isConditionalMediationAvailable = () => Promise.resolve(false);
  });
  const withKey = page.getByRole('button', { name: /^Entrar com (digital|chave|Face)/ });
  const signOut = async () => {
    await page.getByRole('button', { name: 'Conta de Ana' }).click();
    await page.getByRole('menuitem', { name: 'Sair', exact: true }).click();
    await expect(withKey).toBeVisible();
  };

  const user = newUser();
  await page.goto('/cadastro');
  await field(page, 'Nome').fill(user.name);
  await field(page, 'E-mail').fill(user.email);
  await field(page, 'Senha').fill(user.password);
  await field(page, 'Confirmar senha').fill(user.password);
  await button(page, 'Criar conta').click();
  await expect(page).toHaveURL(/\/bem-vindo$/);

  await test.step('criar', async () => {
    await page.goto('/configuracoes');
    await button(page, 'Criar chave neste aparelho').click();
    const dialog = page.getByRole('dialog');
    await field(dialog, 'Senha atual').fill(user.password);
    await field(dialog, 'Nome da chave').fill('Aparelho de teste');
    await button(dialog, 'Criar chave').click();
    await expect(page.getByRole('list', { name: 'Chaves de acesso' })).toContainText(
      'Ainda não usada',
    );
  });

  await test.step('sair e entrar com um toque; sem reconhecer a pessoa, a tela volta como estava', async () => {
    await signOut();
    await recognizes(false);
    await withKey.click();
    await expect(withKey).toBeEnabled();
    await expect(page.getByRole('alert')).toBeHidden();
    await recognizes(true);
    await withKey.click();
    await expect(withKey).toBeHidden();
    await page.goto('/configuracoes');
    await expect(page.getByRole('list', { name: 'Chaves de acesso' })).toContainText('Usada hoje');
  });

  await test.step('apagada, a chave não entra mais', async () => {
    await button(page, 'Apagar Aparelho de teste').click();
    await button(page.getByRole('dialog'), 'Apagar').click();
    await expect(page.getByRole('list', { name: 'Chaves de acesso' })).toBeHidden();
    await signOut();
    await withKey.click();
    await expect(page.getByText('Esta chave não vale mais. Entre com a senha.')).toBeVisible();
  });
  expect(violations).toEqual([]);
});
