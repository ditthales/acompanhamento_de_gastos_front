/// <reference lib="dom" />
import { expect } from '@playwright/test';
import { apiClient, watchCsp } from './csp';
import { button, field, newUser, openMenu, pick, reads, signUp, test } from './helpers';

type Item = { id: string };
type Items = { items: Item[] };

test('do cadastro ao ciclo seguinte, com a API de verdade', async ({ page, context }) => {
  const user = newUser();
  const violations = await watchCsp(context);
  const api = apiClient(page);

  await test.step('criar conta e passar pelo primeiro acesso', async () => {
    await page.goto('/cadastro');
    await signUp(page, user);

    await button(page, 'Nubank').click();
    await field(page, 'Dia de fechamento').fill('25');
    await field(page, 'Dia de vencimento').fill('28');
    await button(page, 'Salvar').click();
    await button(page, 'Continuar').click();

    await button(page, 'Mãe').click();
    await button(page, 'Salvar').click();
    await button(page, 'Continuar').click();

    await button(page, 'Metade para cada um').click();
    await button(page, 'Salvar').click();
    await button(page, 'Continuar').click();

    await button(page, 'Pular este passo').click();
    await button(page, 'Criar ciclo').click();
    await expect(page.getByRole('region', { name: 'Resumo do mês' })).toBeVisible();
  });

  await test.step('lançar uma despesa dividida', async () => {
    await button(page, 'Novo lançamento').click();
    const dialog = page.getByRole('dialog', { name: 'Novo lançamento' });
    await pick(page, dialog, 'Conta', 'Nubank');
    // Dia 1º: depois do fechamento do cartão (25), a compra iria para a fatura do ciclo seguinte.
    const today = await field(dialog, 'Data').inputValue();
    await field(dialog, 'Data').fill(`${today.slice(0, 8)}01`);
    await field(dialog, 'Descrição').fill('Compras do mês');
    await field(dialog, 'Categoria').fill('Mercado');
    await page.getByRole('option', { name: /Mercado/ }).click();
    await field(dialog, 'Valor').fill('200');
    await button(dialog, 'Dividir').click();
    await dialog.getByText('Usar regra', { exact: true }).click();
    await pick(page, dialog, 'Regra', 'Metade para cada um');
    await expect(dialog.getByRole('list', { name: 'Quem paga' })).toContainText(
      reads('Mãe R$ 100,00'),
    );
    await button(dialog, 'Salvar').click();
    await expect(dialog).toBeHidden();
  });

  const summary = page.getByRole('region', { name: 'Resumo do mês' });
  const checklist = page.getByRole('region', { name: 'Checklist' });
  const mother = page
    .getByRole('region', { name: 'Contas por pessoa' })
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: 'Mãe' }) });

  await test.step('conferir painel, checklist e saldo da pessoa', async () => {
    await expect(summary).toContainText(reads('A receber R$ 100,00'));
    await expect(summary).toContainText(reads('A pagar R$ 200,00'));
    await expect(checklist.getByRole('list', { name: 'Despesas' })).toContainText(
      reads('R$ 200,00'),
    );
    await expect(checklist.getByRole('list', { name: 'Receitas' })).toContainText(
      reads('R$ 100,00'),
    );
    await expect(mother).toContainText(reads('Deve neste ciclo R$ 100,00'));
    await expect(page.getByRole('row', { name: /Mercado/ })).toContainText(reads('R$ 200,00'));
  });

  await test.step('combinar R$ 60,00 e receber', async () => {
    await button(page, 'Combinar valor com Mãe').click();
    const agreement = page.getByRole('dialog', { name: 'Combinar valor' });
    await field(agreement, /^Quanto Mãe vai pagar/).fill('60');
    await button(agreement, 'Combinar').click();
    await expect(mother).toContainText(reads('Combinado R$ 60,00 de R$ 100,00'));
    await expect(summary).toContainText(reads('A receber R$ 60,00'));

    await page.getByRole('checkbox', { name: 'Marcar Mãe como recebido' }).click();
    const settlement = page.getByRole('dialog', { name: 'Registrar acerto' });
    await expect(field(settlement, 'Valor')).toHaveValue('60,00');
    await button(settlement, 'Registrar acerto').click();
    await expect(mother).toContainText(reads('Deve neste ciclo R$ 40,00'));
  });

  await test.step('fechar o ciclo e criar o seguinte', async () => {
    await openMenu(page, 'Ciclos');
    await page.getByRole('button', { name: /^Mais ações de/ }).click();
    await page.getByRole('menuitem', { name: 'Fechar ciclo' }).click();
    const closing = page.getByRole('dialog', { name: /^Fechar/ });
    await expect(closing.getByRole('list', { name: /^Passa para/ })).toContainText(
      reads('Mãe R$ 40,00'),
    );
    await button(closing, 'Fechar assim mesmo').click();
    await expect(closing).toBeHidden();

    await button(page, 'Novo ciclo').click();
    const creating = page.getByRole('dialog', { name: 'Novo ciclo' });
    await creating.getByRole('checkbox', { name: 'Tornar este o ciclo atual' }).check();
    await button(creating, 'Criar ciclo').click();
    await expect(creating).toBeHidden();
  });

  await test.step('conferir o valor transferido', async () => {
    await expect(summary).toContainText(reads('A receber R$ 40,00'));
    await expect(summary).toContainText(reads('A pagar R$ 0,00'));
    await expect(mother).toContainText(reads('Deve neste ciclo R$ 40,00'));
    const parts = mother.getByRole('list', { name: 'O que forma o saldo de Mãe' });
    await expect(parts.getByRole('listitem')).toHaveText([/^Veio de .*R\$\s*40,00$/]);
  });

  await test.step('sair e entrar de novo', async () => {
    await button(page, `Conta de ${user.name}`).click();
    await page.getByRole('menuitem', { name: 'Sair' }).click();
    await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
    // Recarregar prova que a sessão acabou no servidor, e não só na tela.
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();

    await field(page, 'E-mail').fill(user.email);
    await field(page, 'Senha').fill(user.password);
    await button(page, 'Entrar').click();
    await expect(mother).toContainText(reads('Deve neste ciclo R$ 40,00'));
  });

  await test.step('recarregar uma tela de dentro mantém a sessão e a tela', async () => {
    const path = new URL(page.url()).pathname;
    expect(path).toMatch(/^\/ciclos\/./);
    await page.reload();
    await expect(mother).toContainText(reads('Deve neste ciclo R$ 40,00'));
    expect(new URL(page.url()).pathname).toBe(path);
  });

  await test.step('atalho do ícone e texto compartilhado abrem no ciclo atual (FE-155)', async () => {
    const cyclePath = new URL(page.url()).pathname;
    const shared = encodeURIComponent('Compra: R$ 45,90 em PADARIA');
    await page.goto(`/compartilhar?text=${shared}`);
    const dialog = page.getByRole('dialog', { name: 'Novo lançamento' });
    await expect(field(dialog, 'Valor')).toHaveValue('45,90');
    await expect(field(dialog, 'Descrição')).toHaveValue('Compra: em PADARIA');
    expect(page.url()).not.toContain('PADARIA');
    await page.goto('/ir/lancamentos');
    await expect(page).toHaveURL(new RegExp(`${cyclePath}/lancamentos$`));
    await page.goto(cyclePath);
    await expect(mother).toBeVisible();
  });

  await test.step('percorrer todas as telas, sem nada bloqueado pela CSP', async () => {
    const cyclePath = new URL(page.url()).pathname;
    const [account] = (await api<Items>('/accounts')).items;
    const person = (await api<Items>('/people')).items.at(-1);
    const month = `${new Date().toISOString().slice(0, 7)}-01`;
    const { plan } = await api<{ plan: Item }>('/installment-plans', {
      description: 'Notebook',
      account_id: account?.id,
      installments_count: 10,
      installment_amount_cents: 35_000,
      first_reference_month: month,
    });
    const goal = await api<Item>('/goals', { name: 'Viagem', target_cents: 500_000 });

    const screens: [path: string, heading: string][] = [
      [cyclePath, 'Resumo do mês'],
      [`${cyclePath}/lancamentos`, 'Lançamentos'],
      ['/ciclos', 'Ciclos'],
      ['/prestacoes', 'Prestações'],
      [`/prestacoes/${plan.id}`, 'Notebook'],
      ['/prestacoes/projecao', 'Projeção de término'],
      ['/prestacoes/credores', 'Saldo por credor'],
      ['/pessoas', 'Pessoas'],
      [`/pessoas/${person?.id}`, 'Mãe'],
      ['/reservas', 'Reservas'],
      [`/reservas/${goal.id}`, 'Viagem'],
      ['/pre-pagos', 'Pré-pagos'],
      ['/cadastros/contas', 'Contas e cartões'],
      ['/cadastros/categorias', 'Categorias'],
      ['/cadastros/orcamentos', 'Orçamentos'],
      ['/cadastros/divisao', 'Regras de divisão'],
      ['/cadastros/recorrentes', 'Itens recorrentes'],
      ['/busca', 'Busca'],
      ['/comparar', 'Comparar ciclos'],
      ['/configuracoes/agentes', 'Agentes de IA'],
      ['/configuracoes/historico', 'Histórico'],
      ['/autorizar', 'Este pedido não vale mais'],
      ['/configuracoes', 'Configurações'],
    ];
    for (const [path, heading] of screens) {
      // Pela navegação do próprio app: recarregar a cada tela esbarraria no limite de renovações.
      await page.evaluate((to) => {
        history.pushState(null, '', to);
        dispatchEvent(new PopStateEvent('popstate'));
      }, path);
      await expect(
        page.getByRole('main').getByRole('heading', { name: heading, exact: true }),
        path,
      ).toBeVisible();
      await page.waitForLoadState('networkidle');
      await expect(page.getByRole('alert'), path).toHaveCount(0);

      // O PDF é montado no navegador, com a fonte e a biblioteca carregadas na hora (FE-137).
      if (path.startsWith('/pessoas/')) {
        const pdf = page.waitForEvent('download');
        await page.getByRole('button', { name: 'Baixar PDF', exact: true }).click();
        expect((await pdf).suggestedFilename()).toMatch(/^extrato-mae-\d{4}-\d{2}-\d{2}\.pdf$/);
      }
      // O do ciclo inteiro também, com as buscas de verdade (FE-179).
      if (path === cyclePath) {
        await page.getByRole('button', { name: 'PDF do ciclo' }).click();
        const pdf = page.waitForEvent('download');
        await page.getByRole('button', { name: 'Baixar PDF', exact: true }).click();
        expect((await pdf).suggestedFilename()).toMatch(/^ciclo-.+-atual-\d{4}-\d{2}-\d{2}\.pdf$/);
        await expect(page.getByRole('dialog')).toHaveCount(0);
      }
    }
  });

  await test.step('a tela de autorizar não abre dentro de outra página', async () => {
    // O cabeçalho é do proxy: sem ele, como em `vite preview`, não há o que conferir.
    if (!process.env.E2E_BASE_URL) return;
    // De dentro da página: só o navegador sabe chegar ao endereço de teste do CI.
    const policy = await page.evaluate(async () =>
      (await fetch('/autorizar')).headers.get('content-security-policy'),
    );
    expect(policy).toContain("frame-ancestors 'none'");
  });

  await test.step('um erro no navegador chega à API, sem dado pessoal', async () => {
    const sent = page.waitForRequest(/\/v1\/client-errors$/);
    await page.evaluate(() => {
      setTimeout(() => {
        throw new Error('Falha em "Mercado" de R$ 12,34');
      });
    });
    const request = await sent;
    expect(request.postDataJSON()).toMatchObject({
      message: 'Error: Falha em [texto] de R$ [número]',
      route: '/configuracoes',
      release: process.env.APP_VERSION ?? expect.stringMatching(/./),
    });
    expect((await request.response())?.status()).toBe(204);
  });

  await test.step('nada da API fica guardado com o app (FE-153)', async () => {
    const saved = await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      const names = await caches.keys();
      const requests = await Promise.all(names.map(async (n) => (await caches.open(n)).keys()));
      return requests.flat().map((request) => new URL(request.url).pathname);
    });
    expect(saved).toContain('/index.html');
    expect(saved.filter((path) => !/^\/(index\.html|assets\/.+)$/.test(path))).toEqual([]);
  });

  await test.step('baixar a planilha e excluir a conta', async () => {
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Planilha (CSV)' }).click();
    expect((await download).suggestedFilename()).toMatch(/^gastos-.+-\d{4}-\d{2}-\d{2}\.csv$/);

    await page.getByRole('button', { name: 'Excluir minha conta' }).click();
    const dialog = page.getByRole('dialog', { name: 'Excluir a conta?' });
    await dialog.getByLabel(/^Sua senha/).fill(user.password);
    await dialog.getByRole('button', { name: 'Excluir minha conta' }).click();
    await expect(page.getByRole('heading', { name: 'Conta excluída' })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expect(page).toHaveURL(/\/conta-excluida$/);
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
    expect(violations).toEqual([]);
  });
});
