import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createQueryClient } from '@/api/query-client';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import type { CategoryTotals } from '@/features/cycles/types';
import { formatMoney } from '@/lib/money';
import { db } from '@/test/db';
import { makeTransaction, mockId } from '@/test/factories';
import { wsUrl } from '@/test/handlers';
import { categoryTotals } from '@/test/handlers/cycle-views';
import { SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

let store: SessionStore;
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
});

const TITLE = 'Gastos por categoria';

async function renderDashboard(cycleId: string = SEED.cycles.open, search = '') {
  window.history.replaceState(null, '', `/ciclos/${cycleId}${search}`);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  render(<App sessionStore={store} queryClient={createQueryClient()} />);
  const section = await screen.findByRole('region', { name: TITLE });
  return { user, section };
}

/** A tabela carregada (o gráfico vem por `lazy`, a tabela não). */
const tableOf = async (section: HTMLElement) => within(section).findByRole('table');

/** O texto como aparece na tela (o Testing Library normaliza o espaço não separável). */
const money = (cents: number) => formatMoney(cents).replace(/\s/g, ' ');

const rowOf = (table: HTMLElement, name: string) =>
  within(table)
    .getAllByRole('row')
    .find((row) => within(row).queryByRole('link', { name: new RegExp(name) }) !== null)!;

/** Grava a query string das chamadas a `category-totals`. */
function spyTotals() {
  const searches: string[] = [];
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    if (url.pathname.endsWith('/category-totals')) searches.push(url.search);
  });
  return searches;
}

/** Responde com o cálculo do mock, mudado por `change`. */
function withTotals(change: (body: CategoryTotals) => Partial<CategoryTotals>) {
  server.use(
    http.get(wsUrl('/cycles/:id/category-totals'), ({ request, params }) => {
      const query = new URL(request.url).searchParams;
      const share = query.get('share') === 'mine' ? 'mine' : 'total';
      const groupBy = query.get('group_by') === 'parent' ? 'parent' : 'category';
      const body = categoryTotals(SEED_WS, String(params.id), { share, groupBy });
      return HttpResponse.json({ ...body, ...change(body) });
    }),
  );
}

const withPositiveBalance = (cents: number) =>
  withTotals(() => ({ positive_balance_cents: cents }));

const NO_DIFFERENCE = {
  expenses_cents: 130000,
  people_cents: 0,
  statement_carried_in_cents: 0,
  statement_adjustments_cents: 0,
  goal_contributions_cents: 0,
  budget_reserved_cents: 0,
  total_expense_cents: 130000,
};
const withReconciliation = (change: Partial<typeof NO_DIFFERENCE>) =>
  withTotals(() => ({ reconciliation: { ...NO_DIFFERENCE, ...change } }));

describe('Painel: Gráficos por categoria (FE-042)', () => {
  it('tabela com as cores das categorias, e a soma bate com total_cents', async () => {
    const { section } = await renderDashboard();
    const table = await tableOf(section);
    const totals = categoryTotals(SEED_WS, SEED.cycles.open, {
      share: 'total',
      groupBy: 'category',
    });

    const names = within(table)
      .getAllByRole('link')
      .map((link) => link.textContent);
    expect(names).toEqual(['CACasa', 'MCMercado', 'CFComer fora', 'TUUber']);

    const mercado = rowOf(table, 'Mercado');
    expect(mercado).toHaveTextContent(money(45230));
    expect(mercado).toHaveTextContent('33,1%');
    // A cor só existe no estilo do chip, que é o primeiro filho do link.
    // eslint-disable-next-line testing-library/no-node-access
    const chip = within(mercado).getByRole('link').firstElementChild;
    expect(chip).toHaveStyle({ backgroundColor: 'rgb(147, 196, 125)' }); // #93C47D

    const sum = totals.items.reduce((s, i) => s + i.amount_cents, 0);
    expect(sum).toBe(totals.total_cents);
    const footer = within(table).getByRole('rowheader', { name: 'Total' });
    expect(within(table).getAllByRole('row').at(-1)).toHaveTextContent(money(sum));
    expect(footer).toBeInTheDocument();

    expect(await axe(section)).toHaveNoViolations();
  });

  it('"Só meu" refaz a consulta com share=mine e mostra a minha parte', async () => {
    const searches = spyTotals();
    const { user, section } = await renderDashboard();
    const table = await tableOf(section);
    expect(rowOf(table, 'Comer fora')).toHaveTextContent(money(24000));

    await user.click(within(section).getByRole('radio', { name: 'Só meu' }));

    await waitFor(() => expect(searches.at(-1)).toContain('share=mine'));
    await waitFor(() =>
      expect(rowOf(within(section).getByRole('table'), 'Comer fora')).toHaveTextContent(
        money(14400),
      ),
    );
    const mineTable = within(section).getByRole('table');
    expect(window.location.search).toBe('?share=mine');
    const mine = categoryTotals(SEED_WS, SEED.cycles.open, { share: 'mine', groupBy: 'category' });
    expect(within(mineTable).getAllByRole('row').at(-1)).toHaveTextContent(money(mine.total_cents));
  });

  it('"Agrupar subcategorias" pede group_by=parent e soma Uber em Transporte', async () => {
    const searches = spyTotals();
    const { user, section } = await renderDashboard();
    await tableOf(section);

    await user.click(within(section).getByRole('radio', { name: 'Agrupar subcategorias' }));

    await waitFor(() => expect(searches.at(-1)).toContain('group_by=parent'));
    expect(await within(section).findByRole('link', { name: /Transporte/ })).toBeInTheDocument();
    expect(within(section).queryByRole('link', { name: /Uber/ })).not.toBeInTheDocument();
  });

  it('fatia "Saldo positivo" aparece com saldo > 0, só no modo Total', async () => {
    withPositiveBalance(270000);
    const { user, section } = await renderDashboard();
    await tableOf(section);

    expect(await within(section).findByText('Saldo positivo')).toBeInTheDocument();
    expect(within(section).getByText(money(270000))).toBeInTheDocument();
    expect(
      await within(section).findByRole('img', { name: /Pizza dos gastos por categoria/ }),
    ).toBeInTheDocument();

    await user.click(within(section).getByRole('radio', { name: 'Só meu' }));
    await waitFor(() =>
      expect(within(section).queryByText('Saldo positivo')).not.toBeInTheDocument(),
    );
  });

  it('fatia "Saldo positivo" some com saldo ≤ 0', async () => {
    withPositiveBalance(0);
    const { section } = await renderDashboard();
    await tableOf(section);
    expect(within(section).queryByText('Saldo positivo')).not.toBeInTheDocument();
  });

  it('"Sem categoria" aparece com category_id null e filtra a lista com category_id=none', async () => {
    db.transactions.push({
      ...makeTransaction({
        id: mockId('transaction', 90),
        category_id: null,
        description: 'Padaria',
        amount_cents: 1200,
      }),
      workspace_id: SEED_WS,
    });
    const { user, section } = await renderDashboard();
    const table = await tableOf(section);

    const row = rowOf(table, 'Sem categoria');
    expect(row).toHaveTextContent(money(1200));

    await user.click(within(row).getByRole('link'));
    await waitFor(() =>
      expect(window.location.pathname).toBe(`/ciclos/${SEED.cycles.open}/lancamentos`),
    );
    expect(window.location.search).toBe('?category_id=none');
  });

  it('clique numa categoria navega com ?category_id=', async () => {
    const { user, section } = await renderDashboard();
    const table = await tableOf(section);

    await user.click(within(table).getByRole('link', { name: /Mercado/ }));

    await waitFor(() =>
      expect(window.location.pathname).toBe(`/ciclos/${SEED.cycles.open}/lancamentos`),
    );
    expect(window.location.search).toBe(`?category_id=${mockId('category', 1)}`);
  });

  it('Pizza | Barras fica na URL e troca o gráfico', async () => {
    const { user, section } = await renderDashboard(SEED.cycles.open, '?chart=bars');
    await tableOf(section);
    expect(
      await within(section).findByRole('img', { name: /Barras dos gastos/ }),
    ).toBeInTheDocument();

    await user.click(within(section).getByRole('radio', { name: 'Pizza' }));
    expect(
      await within(section).findByRole('img', { name: /Pizza dos gastos/ }),
    ).toBeInTheDocument();
    expect(window.location.search).toBe('');
  });

  it('sem gastos: "Nenhuma despesa neste ciclo"', async () => {
    const { section } = await renderDashboard(SEED.cycles.planned);
    expect(
      await within(section).findByRole('heading', { name: 'Nenhuma despesa neste ciclo' }),
    ).toBeInTheDocument();
  });

  it('erro mostra a mensagem e "Tentar de novo"', async () => {
    server.use(
      http.get(wsUrl('/cycles/:id/category-totals'), () =>
        HttpResponse.json(
          { error: { code: 'FORBIDDEN', message: 'Sem permissão.' } },
          { status: 403 },
        ),
      ),
    );
    const { section } = await renderDashboard();
    expect(await within(section).findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar os gastos por categoria.',
    );
    expect(within(section).getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  });
});

describe('Painel: do total por categoria às despesas do resumo (FE-147)', () => {
  const SUM = 'Do total por categoria às despesas do resumo';
  /** As linhas da conta, como o leitor de tela as lê: nome e valor juntos. */
  const sumRows = (section: HTMLElement) =>
    within(within(section).getByRole('list', { name: SUM }))
      .getAllByRole('listitem')
      .map((li) => li.textContent.replace(/\s/g, ' '));

  it('mostra só as parcelas diferentes de zero, com sinal, e chega ao total do resumo', async () => {
    withReconciliation({
      people_cents: -12000,
      budget_reserved_cents: 5000,
      total_expense_cents: 123000,
    });
    const { section } = await renderDashboard();
    await tableOf(section);
    expect(sumRows(section)).toEqual([
      `Total por categoria ${money(130000)}`,
      `Contas com pessoasO que elas devem abate o que você paga. ${money(-12000)}`,
      `Reservado em orçamentos +${money(5000)}`,
      `Despesas no resumo do mês ${money(123000)}`,
    ]);
    // Na pizza, a linha da conta é também a legenda da fatia: não aparece duas vezes.
    expect(within(section).getAllByText('Reservado em orçamentos')).toHaveLength(1);
    expect(await axe(section)).toHaveNoViolations();
  });

  it('resto de fatura, aportes e contas com pessoas que somam aparecem com "+"', async () => {
    withReconciliation({
      people_cents: 7000,
      statement_carried_in_cents: 20000,
      goal_contributions_cents: 30000,
      total_expense_cents: 187000,
    });
    const { section } = await renderDashboard();
    await tableOf(section);
    expect(sumRows(section).slice(1, 4)).toEqual([
      `Contas com pessoasO que você deve a elas além do lançado neste ciclo. +${money(7000)}`,
      `Resto de fatura do ciclo anterior +${money(20000)}`,
      `Aportes em reservas +${money(30000)}`,
    ]);
  });

  it('a última linha é o total de despesas de "Total do ciclo"', async () => {
    const { section } = await renderDashboard();
    await tableOf(section);
    const total = /R\$ [\d.,]+$/.exec(sumRows(section).at(-1)!)![0];
    const summary = screen.getByRole('region', { name: 'Resumo do mês' });
    expect(summary.textContent.replace(/\s/g, ' ')).toContain(`despesas ${total}`);
  });

  it('sem diferença, a conta não aparece', async () => {
    withReconciliation({});
    const { section } = await renderDashboard();
    await tableOf(section);
    expect(within(section).queryByRole('list', { name: SUM })).not.toBeInTheDocument();
  });

  it('"Só meu" troca a conta por uma frase, e a pizza volta a ter a legenda do reservado', async () => {
    withTotals(() => ({
      budget_reserved_cents: 5000,
      reconciliation: {
        ...NO_DIFFERENCE,
        budget_reserved_cents: 5000,
        total_expense_cents: 135000,
      },
    }));
    const { user, section } = await renderDashboard();
    await tableOf(section);
    const hint = 'Só a sua parte dos gastos. O resumo do mês usa o valor cheio.';
    expect(within(section).queryByText(hint)).not.toBeInTheDocument();

    await user.click(within(section).getByRole('radio', { name: 'Só meu' }));
    expect(await within(section).findByText(hint)).toBeInTheDocument();
    expect(within(section).queryByRole('list', { name: SUM })).not.toBeInTheDocument();
    expect(within(section).getByText('Reservado em orçamentos')).toBeInTheDocument();

    await user.click(within(section).getByRole('radio', { name: 'Barras' }));
    await waitFor(() =>
      expect(within(section).queryByText('Reservado em orçamentos')).not.toBeInTheDocument(),
    );
  });

  it('nas barras e com as subcategorias agrupadas, a conta continua', async () => {
    withReconciliation({ goal_contributions_cents: 5000, total_expense_cents: 135000 });
    const { section } = await renderDashboard(SEED.cycles.open, '?chart=bars&group_by=parent');
    await tableOf(section);
    expect(sumRows(section)).toHaveLength(3);
  });

  it('com categoria negativa, as porcentagens dividem a soma das positivas', async () => {
    withTotals((body) => ({
      items: [
        { ...body.items[0]!, name: 'Mercado', amount_cents: 90000, percent: 0.9 },
        { ...body.items[1]!, name: 'Lazer', amount_cents: 30000, percent: 0.3 },
        {
          ...body.items[2]!,
          category_id: null,
          name: 'Sem categoria',
          amount_cents: -20000,
          percent: -0.2,
        },
      ],
      total_cents: 100000,
    }));
    const { section } = await renderDashboard();
    const table = await tableOf(section);
    const lastCell = (row: HTMLElement) => within(row).getAllByRole('cell').at(-1)!.textContent;
    expect(lastCell(rowOf(table, 'Mercado'))).toBe('75%');
    expect(lastCell(rowOf(table, 'Lazer'))).toBe('25%');
    expect(lastCell(rowOf(table, 'Sem categoria'))).toBe('–');
    expect(lastCell(within(table).getAllByRole('row').at(-1)!)).toBe('');
  });
});
