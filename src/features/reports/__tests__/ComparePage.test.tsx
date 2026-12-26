import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { formatMoney } from '@/lib/money';
import { db } from '@/test/db';
import { makeTransaction, mockId } from '@/test/factories';
import { categoryTotals } from '@/test/handlers/cycle-views';
import { errorResponse, wsUrl } from '@/test/handlers/shared';
import { SEED, SEED_WS, seedHistory } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';
import type { CycleComparison } from '../types';

/** A página vem sob demanda, com o Recharts: passa do segundo padrão numa máquina carregada. */
const SLOW = { timeout: 4000 };
const MARKET = mockId('category', 1);
const EATING_OUT = mockId('category', 7);

let store: SessionStore;
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
});

function renderApp(path: string) {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  return { user, ...render(<App sessionStore={store} queryClient={createQueryClient()} />) };
}

/** As consultas à comparação que chegaram ao servidor. */
function spyReports() {
  const calls: string[] = [];
  server.events.on('request:start', ({ request }) => {
    const { pathname, search } = new URL(request.url);
    if (pathname.endsWith('/reports/cycles')) calls.push(decodeURIComponent(search));
  });
  return calls;
}

const table = () => screen.findByRole('table', {}, SLOW);
const row = async (name: string | RegExp) =>
  within(await table()).getByRole('row', {
    name: name instanceof RegExp ? name : new RegExp(name),
  });
const url = () => new URLSearchParams(window.location.search);
const money = (cents: number) => formatMoney(cents);

const respond = (body: CycleComparison) =>
  server.use(http.get(wsUrl('/reports/cycles'), () => HttpResponse.json(body)));

describe('Comparar ciclos (FE-121)', () => {
  it('abre pelo menu, com os últimos 6 ciclos e o total', async () => {
    seedHistory(db);
    const calls = spyReports();
    const { user } = renderApp(`/ciclos/${SEED.cycles.open}`);
    await user.click(await screen.findByRole('link', { name: 'Comparar' }, SLOW));
    expect(await screen.findByRole('heading', { name: 'Comparar ciclos' }, SLOW)).toBeVisible();
    // Categoria, 6 ciclos, média e total; o planejado fica fora dos "últimos".
    expect(within(await table()).getAllByRole('columnheader')).toHaveLength(9);
    expect(calls).toEqual(['?last=6&group_by=category&share=total']);
    expect(window.location.search).toBe('');
  });

  it('os controles mudam a chamada e a URL', async () => {
    seedHistory(db);
    const calls = spyReports();
    const { user } = renderApp('/comparar');
    await table();

    await user.click(screen.getByRole('radio', { name: 'Só meu' }));
    await waitFor(() => expect(calls.at(-1)).toBe('?last=6&group_by=category&share=mine'));
    await user.click(screen.getByRole('radio', { name: 'Agrupar subcategorias' }));
    await waitFor(() => expect(calls.at(-1)).toBe('?last=6&group_by=parent&share=mine'));
    await user.click(screen.getByRole('combobox', { name: 'Período' }));
    await user.click(await screen.findByRole('option', { name: 'Últimos 12 ciclos' }));
    await waitFor(() => expect(calls.at(-1)).toBe('?last=12&group_by=parent&share=mine'));
    expect(url().toString()).toBe('share=mine&group_by=parent&last=12');

    // De volta ao padrão, a URL fica limpa.
    await user.click(screen.getByRole('radio', { name: 'Total' }));
    await user.click(screen.getByRole('radio', { name: 'Categoria' }));
    expect(url().toString()).toBe('last=12');
  });

  it('o intervalo começa no que está na tela e chega aos planejados', async () => {
    seedHistory(db);
    const calls = spyReports();
    const { user } = renderApp('/comparar');
    await table();
    await user.click(screen.getByRole('combobox', { name: 'Período' }));
    await user.click(await screen.findByRole('option', { name: 'Escolher os meses' }));
    expect(await screen.findByLabelText('De')).toHaveValue('2026-07');
    expect(screen.getByLabelText('Até')).toHaveValue('2027-01');
    await waitFor(() =>
      expect(calls.at(-1)).toBe('?from=2026-07-01&to=2027-01-01&group_by=category&share=total'),
    );
    expect(await screen.findByRole('columnheader', { name: /Planejado/ }, SLOW)).toBeVisible();
  });

  it('com o fim antes do início, avisa e não consulta', async () => {
    seedHistory(db);
    const calls = spyReports();
    renderApp('/comparar?from=2026-07&to=2026-12');
    await table();
    fireEvent.change(screen.getByLabelText('Até'), { target: { value: '2026-05' } });
    expect(await screen.findByText('O fim vem antes do início.')).toBeVisible();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(calls).toHaveLength(1);
  });

  it('os valores batem com o painel de cada ciclo', async () => {
    seedHistory(db);
    renderApp('/comparar?share=mine');
    const cells = within(await row(/Mercado/)).getAllByRole('cell');
    const cycles = db.cycles
      .filter((c) => c.status !== 'planned')
      .sort((a, b) => a.reference_month.localeCompare(b.reference_month))
      .slice(-6);
    cycles.forEach((c, i) => {
      const item = categoryTotals(SEED_WS, c.id, {
        share: 'mine',
        groupBy: 'category',
      }).items.find((t) => t.category_id === MARKET);
      expect(cells[i]?.textContent).toContain(money(item?.my_amount_cents ?? 0));
    });
  });

  it('o valor abre os lançamentos com os filtros certos', async () => {
    seedHistory(db);
    db.transactions.push({
      ...makeTransaction({
        id: mockId('transaction', 900),
        cycle_id: SEED.cycles.open,
        category_id: null,
        amount_cents: 4321,
        my_amount_cents: 4321,
      }),
      workspace_id: SEED_WS,
    });
    renderApp('/comparar?share=mine');
    const last = async (name: RegExp) => {
      const links = within(await row(name)).getAllByRole('link');
      return links.at(-1)!;
    };
    const base = `/ciclos/${SEED.cycles.open}/lancamentos?`;
    expect(await last(/Comer fora/)).toHaveAttribute(
      'href',
      `${base}category_id=${EATING_OUT}&type=expense&share=mine`,
    );
    expect(await last(/Sem categoria/)).toHaveAttribute(
      'href',
      `${base}category_id=none&type=expense&share=mine`,
    );
    expect(await last(/^Receitas/)).toHaveAttribute('href', `${base}type=income&share=mine`);
    expect(await last(/^Despesas/)).toHaveAttribute('href', `${base}type=expense&share=mine`);
  });

  it('clicar numa categoria mostra só ela no gráfico, e a URL guarda', async () => {
    seedHistory(db);
    const { user } = renderApp('/comparar');
    await user.click(
      within(await table()).getByRole('button', { name: 'Mostrar Mercado no gráfico' }),
    );
    expect(await screen.findByRole('heading', { name: 'Despesas em Mercado' })).toBeVisible();
    expect(screen.getByRole('img', { name: /^Despesas em Mercado por ciclo/ })).toBeInTheDocument();
    expect(url().get('categoria')).toBe(MARKET);
    expect(screen.getByRole('button', { name: 'Mostrar Mercado no gráfico' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(screen.getByRole('button', { name: 'Voltar para receitas e despesas' }));
    expect(await screen.findByRole('heading', { name: 'Receitas e despesas' })).toBeVisible();
    expect(url().has('categoria')).toBe(false);
  });

  it('a tabela tem tudo o que o gráfico mostra', async () => {
    const cycle = (n: number, status: 'closed' | 'open' | 'planned', income: number) => ({
      id: mockId('cycle', n),
      label: `ciclo ${n}`,
      reference_month: `2026-1${n - 1}-01`,
      status,
      income_cents: income,
      expense_cents: n * 10000,
      net_cents: income - n * 10000,
    });
    respond({
      share: 'total',
      cycles: [cycle(1, 'closed', 50000), cycle(2, 'open', 0), cycle(3, 'planned', 30000)],
      categories: [
        {
          category_id: MARKET,
          name: 'Mercado',
          color: '#93C47D',
          values_cents: [10000, 20000, 30000],
          total_cents: 60000,
          average_cents: 15000,
        },
      ],
    });
    const { container } = renderApp('/comparar');
    const texts = async (name: RegExp) =>
      within(await row(name))
        .getAllByRole('cell')
        .map((c) => c.textContent);
    expect((await texts(/^Receitas/)).slice(0, 3)).toEqual([
      money(50000),
      `–${money(0)}`,
      money(30000),
    ]);
    expect((await texts(/^Despesas/)).slice(0, 3)).toEqual([10000, 20000, 30000].map(money));
    expect((await texts(/^Diferença/)).slice(0, 3)).toEqual(
      [40000, -20000, 0].map((c) => formatMoney(c, { sign: 'always' })),
    );
    expect(await texts(/Mercado/)).toEqual([10000, 20000, 30000, 15000, 60000].map(money));
    expect(screen.getByRole('columnheader', { name: /ciclo 2.*Atual/ })).toBeVisible();
    expect(screen.getByRole('columnheader', { name: /ciclo 3.*Planejado/ })).toBeVisible();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('destaca o ciclo atual contra a média; média 0 não mostra porcentagem', async () => {
    const cycles = (['closed', 'open'] as const).map((status, i) => ({
      id: mockId('cycle', i + 1),
      label: `ciclo ${i + 1}`,
      reference_month: `2026-1${i + 1}-01`,
      status,
      income_cents: 0,
      expense_cents: 1000,
      net_cents: -1000,
    }));
    const category = (n: number, name: string, values: number[], average: number) => ({
      category_id: mockId('category', n),
      name,
      color: null,
      values_cents: values,
      total_cents: values[0]! + values[1]!,
      average_cents: average,
    });
    respond({
      share: 'total',
      cycles,
      categories: [
        category(1, 'Comer fora', [29000, 61000], 45000),
        category(2, 'Estornos', [-5000, 5000], 0),
      ],
    });
    renderApp('/comparar');
    const section = await screen.findByRole('region', { name: 'O que mudou em ciclo 2' }, SLOW);
    const [first, second] = within(section).getAllByRole('listitem');
    expect(first).toHaveTextContent(/Comer fora: R\$\s610,00\s*36% acima da média/);
    expect(second).toHaveTextContent(/Estornos: R\$\s50,00\s*a média do período é R\$\s0,00/);
    expect(second).not.toHaveTextContent('%');
  });

  it('com um ciclo só, explica que falta histórico', async () => {
    db.cycles = db.cycles.filter((c) => c.status === 'open');
    renderApp('/comparar');
    expect(await screen.findByText('Ainda falta histórico', {}, SLOW)).toBeVisible();
    expect(screen.getByRole('link', { name: /^Abrir / })).toHaveAttribute(
      'href',
      `/ciclos/${SEED.cycles.open}`,
    );
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('sem ciclo no período, aponta para os ciclos', async () => {
    renderApp('/comparar?from=2020-01&to=2020-06');
    expect(await screen.findByText('Nenhum ciclo neste período', {}, SLOW)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Ver os ciclos' })).toHaveAttribute('href', '/ciclos');
  });

  it('com 24 ciclos pedidos, mostra todos os que existem', async () => {
    seedHistory(db);
    renderApp('/comparar?last=24');
    expect(within(await table()).getAllByRole('columnheader')).toHaveLength(12 + 3);
  });

  it('quando falha, dá para tentar de novo', async () => {
    server.use(
      http.get(wsUrl('/reports/cycles'), () => errorResponse(400, 'VALIDATION_ERROR'), {
        once: true,
      }),
    );
    const { user } = renderApp('/comparar');
    expect(await screen.findByRole('alert', {}, SLOW)).toHaveTextContent(
      'Não foi possível comparar os ciclos.',
    );
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await table()).toBeVisible();
  });
});
