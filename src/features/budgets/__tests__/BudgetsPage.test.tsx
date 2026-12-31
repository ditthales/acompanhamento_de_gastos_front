import { notifications } from '@mantine/notifications';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { db } from '@/test/db';
import { errorOnce } from '@/test/errors';
import { mockId } from '@/test/factories';
import { errorResponse, wsUrl } from '@/test/handlers';
import { cycleBudgets } from '@/test/handlers/budgets';
import { asViewer } from '@/test/roles';
import { SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

const cat = (n: number) => mockId('category', n);
const MARKET = cat(1);
const TRANSPORT = cat(3);
const UBER = cat(11);

let store: SessionStore;
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
  notifications.cleanQueue();
});

const setBudget = (category_id: string, amount_cents: number, cycle_id: string | null = null) =>
  db.budgets.push({ workspace_id: SEED_WS, category_id, cycle_id, amount_cents });

const budget = (category_id: string, cycle_id: string | null = null) =>
  db.budgets.find((b) => b.category_id === category_id && b.cycle_id === cycle_id)?.amount_cents;

async function renderBudgets(cycleId?: string) {
  window.history.replaceState(null, '', cycleId ? `/ciclos/${cycleId}` : '/cadastros/orcamentos');
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={createQueryClient()} />);
  if (cycleId) {
    // O ciclo aberto continua selecionado nas telas sem ciclo.
    await user.click(await screen.findByRole('link', { name: 'Cadastros' }));
    await user.click(await screen.findByRole('tab', { name: 'Orçamentos' }));
  }
  await screen.findByRole('heading', { name: 'Orçamentos', level: 1 });
  return { user, ...utils };
}

function spyWrites() {
  const calls: { method: string; url: string; body: unknown }[] = [];
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    if (request.method === 'GET' || !url.pathname.includes('/budgets')) return;
    const entry = {
      method: request.method,
      url: url.pathname.split('/budgets/')[1]! + url.search,
      body: undefined as unknown,
    };
    calls.push(entry);
    void request
      .clone()
      .text()
      .then((text) => (entry.body = text ? (JSON.parse(text) as unknown) : undefined));
  });
  return calls;
}

const field = (name: string) => screen.findByRole('textbox', { name: `Limite de ${name}` });

describe('Orçamentos (FE-090)', () => {
  it('sem limites, explica e sugere as categorias de maior gasto, a minha parte', async () => {
    const { user, container } = await renderBudgets();
    expect(await screen.findByText('Nenhum limite ainda')).toBeVisible();
    const list = await screen.findByRole('list', {
      name: 'Onde você mais gastou em dez-26-jan-27',
    });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent.replace(/\u00a0/g, ' ')),
    ).toEqual(['CasaR$ 650,00', 'MercadoR$ 452,30', 'Comer foraR$ 144,00']);
    expect(await axe(container)).toHaveNoViolations();

    await user.click(within(list).getByRole('button', { name: /^Definir limite para Mercado/ }));
    expect(await field('Mercado')).toHaveFocus();
  });

  it('define R$ 600,00 em Transporte num campo só, e o painel recebe o limite', async () => {
    const calls = spyWrites();
    const { user } = await renderBudgets();
    await user.type(
      await screen.findByRole('textbox', { name: 'Adicionar categoria' }),
      't{Enter}',
    );
    const input = await field('Transporte');
    expect(input).toHaveFocus();
    await user.type(input, '600');
    await user.tab();
    expect(await screen.findByText('Limite de Transporte salvo.')).toBeInTheDocument();
    expect(calls).toEqual([
      { method: 'PUT', url: TRANSPORT, body: { amount_cents: 60000, cycle_id: null } },
    ]);
    expect(cycleBudgets(SEED_WS, SEED.cycles.open).items).toMatchObject([
      { name: 'Transporte', limit_cents: 60000, is_override: false },
    ]);
  });

  it('troca com Enter, aceita conta e apaga com o campo vazio, sem a linha sumir', async () => {
    setBudget(MARKET, 50000);
    const calls = spyWrites();
    const { user } = await renderBudgets();
    const input = await field('Mercado');
    expect(input).toHaveValue('500,00');
    const categories = screen.getByRole('list', { name: 'Orçamentos' });
    expect(within(categories).getByText(/^Gastou/)).toHaveTextContent('Gastou R$ 452,30');

    await user.clear(input);
    await user.type(input, '4*125,50');
    expect(screen.getByText('= R$ 502,00')).toBeVisible();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(budget(MARKET)).toBe(50200));
    // Sair do campo depois do Enter não grava de novo.
    await user.tab();
    expect(calls).toHaveLength(1);

    await user.clear(input);
    await user.tab();
    expect(await screen.findByText('Mercado ficou sem limite próprio.')).toBeInTheDocument();
    expect(calls[1]).toMatchObject({ method: 'DELETE', url: MARKET });
    expect(budget(MARKET)).toBeUndefined();
    expect(await field('Mercado')).toHaveValue('');
  });

  it('R$ 0,00 é um limite, e texto inválido não grava', async () => {
    setBudget(MARKET, 50000);
    const calls = spyWrites();
    const { user } = await renderBudgets();
    const input = await field('Mercado');
    await user.clear(input);
    await user.type(input, 'abc');
    await user.tab();
    expect(input).toBeInvalid();
    expect(calls).toHaveLength(0);
    await user.clear(input);
    await user.type(input, '0{Enter}');
    await waitFor(() => expect(budget(MARKET)).toBe(0));
  });

  it('Esc desfaz o que foi digitado e não salva', async () => {
    setBudget(MARKET, 50000);
    const calls = spyWrites();
    const { user } = await renderBudgets();
    const input = await field('Mercado');
    for (const typed of ['900', 'abc']) {
      await user.clear(input);
      await user.type(input, `${typed}{Escape}`);
      expect(input).toHaveValue('500,00');
    }
    await user.tab();
    expect(calls).toHaveLength(0);
    expect(budget(MARKET)).toBe(50000);
  });

  it('erro volta o valor antigo e avisa', async () => {
    setBudget(MARKET, 50000);
    const { user } = await renderBudgets();
    const input = await field('Mercado');
    errorOnce('PUT', '/budgets/:id', 500, 'INTERNAL');
    await user.clear(input);
    await user.type(input, '900{Enter}');
    expect(await screen.findByText(/O limite de Mercado não foi salvo/)).toBeVisible();
    await waitFor(() => expect(input).toHaveValue('500,00'));
  });

  it('exceção de um ciclo não muda os outros, e dá para voltar ao padrão', async () => {
    setBudget(MARKET, 50000);
    const calls = spyWrites();
    const { user } = await renderBudgets();
    await field('Mercado');
    await user.click(screen.getByRole('radio', { name: 'Só dez-26-jan-27' }));
    const input = await field('Mercado');
    // O padrão é a sugestão do campo vazio.
    expect(input).toHaveValue('');
    expect(input).toHaveAttribute('placeholder', '500,00');
    await user.type(input, '800{Enter}');
    const back = await screen.findByRole('button', { name: /^Voltar Mercado ao padrão de R\$/ });
    expect(calls[0]!.body).toEqual({ amount_cents: 80000, cycle_id: SEED.cycles.open });
    expect(budget(MARKET)).toBe(50000);
    expect(cycleBudgets(SEED_WS, SEED.cycles.planned).items[0]).toMatchObject({
      limit_cents: 50000,
      is_override: false,
    });

    // No padrão, a linha conta que este ciclo é diferente.
    await user.click(screen.getByRole('radio', { name: 'Todos os ciclos' }));
    expect(await field('Mercado')).toHaveValue('500,00');
    expect(screen.getByText('R$ 800,00 só em dez-26-jan-27')).toBeVisible();

    await user.click(screen.getByRole('radio', { name: 'Só dez-26-jan-27' }));
    await user.click(await screen.findByRole('button', { name: back.getAttribute('aria-label')! }));
    await waitFor(async () => expect(await field('Mercado')).toHaveValue(''));
    expect(calls[1]).toMatchObject({
      method: 'DELETE',
      url: `${MARKET}?cycle_id=${SEED.cycles.open}`,
    });
    expect(budget(MARKET)).toBe(50000);
  });

  it('avisa quando pai e filha têm limite, e quando as filhas somam mais', async () => {
    setBudget(TRANSPORT, 60000);
    setBudget(UBER, 15000);
    const { user } = await renderBudgets();
    const input = await field('Uber');
    const warning = await screen.findByText(/O limite de Transporte já conta as subcategorias/);
    expect(warning).not.toHaveTextContent('somam');
    await user.clear(input);
    await user.type(input, '700{Enter}');
    await waitFor(() =>
      expect(warning).toHaveTextContent(
        'Os das subcategorias somam R$ 700,00, mais que os R$ 600,00 de Transporte.',
      ),
    );
    // Só avisa: o limite foi gravado.
    expect(budget(UBER)).toBe(70000);
  });

  it('mostra só as categorias com limite, e todas as de despesa quando pedido', async () => {
    setBudget(UBER, 15000);
    const { user } = await renderBudgets();
    // Filha sem o pai na lista leva o caminho.
    expect(await screen.findByText('Transporte › Uber')).toBeVisible();
    expect(screen.queryByRole('textbox', { name: 'Limite de Casa' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('switch', { name: 'Mostrar todas as categorias' }));
    expect(await field('Casa')).toBeVisible();
    expect(screen.queryByRole('textbox', { name: 'Limite de Salário' })).not.toBeInTheDocument();
    const transport = screen.getByRole('list', { name: 'Subcategorias de Transporte' });
    expect(within(transport).getAllByRole('listitem')).toHaveLength(2);
  });

  it('ciclo fechado: só os limites guardados nele, para leitura', async () => {
    setBudget(MARKET, 40000, SEED.cycles.closed);
    setBudget(MARKET, 50000);
    // Padrões criados depois: não entram, nem no aviso de pai e filha.
    setBudget(TRANSPORT, 60000, SEED.cycles.closed);
    setBudget(UBER, 70000);
    const { user } = await renderBudgets(SEED.cycles.closed);
    await field('Mercado');
    await user.click(screen.getByRole('switch', { name: 'Mostrar todas as categorias' }));
    await user.click(screen.getByRole('radio', { name: 'Só nov-dez-26' }));

    expect(await screen.findByText('Limite de R$ 400,00')).toBeVisible();
    expect(screen.getByText('Limite de R$ 600,00')).toBeVisible();
    expect(screen.getByText(/Este ciclo está fechado/)).toBeVisible();
    expect(within(screen.getByRole('list', { name: 'Orçamentos' })).getAllByRole('listitem'))
      // Nem as outras categorias, nem o Uber.
      .toHaveLength(2);
    expect(screen.queryByText(/^Padrão|^Só neste ciclo|já conta as subcategorias/)).toBeNull();
    expect(screen.queryByRole('button', { name: /ao padrão/ })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Limite de Mercado' })).toBeNull();
  });

  it('ciclo que fechou sem limites diz isso, e o padrão continua editável em todos', async () => {
    setBudget(MARKET, 50000);
    const { user, container } = await renderBudgets(SEED.cycles.closed);
    await field('Mercado');
    await user.click(screen.getByRole('radio', { name: 'Só nov-dez-26' }));
    expect(await screen.findByText('Este ciclo fechou sem limites')).toBeVisible();
    expect(screen.queryByText('Mercado')).toBeNull();
    expect(screen.queryByRole('list', { name: /^Onde você mais gastou/ })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Adicionar categoria' })).toBeNull();
    expect(await axe(container)).toHaveNoViolations();
    expect(cycleBudgets(SEED_WS, SEED.cycles.closed)).toEqual({
      items: [],
      totals: { limit_cents: 0, spent_cents: 0, remaining_cents: 0, reserved_cents: 0 },
    });

    await user.click(screen.getByRole('radio', { name: 'Todos os ciclos' }));
    const input = await field('Mercado');
    await user.clear(input);
    await user.type(input, '550{Enter}');
    await waitFor(() => expect(budget(MARKET)).toBe(55000));
  });

  it('viewer vê os limites, sem editar', async () => {
    setBudget(MARKET, 50000);
    asViewer();
    const { container } = await renderBudgets();
    expect(await screen.findByText('Limite de R$ 500,00')).toBeVisible();
    expect(screen.getByText('Você pode ver os orçamentos, mas não editar.')).toBeVisible();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Adicionar categoria' })).toBeNull();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('falha ao carregar mostra o erro e tenta de novo', async () => {
    setBudget(MARKET, 50000);
    let fail = true;
    server.use(
      http.get(wsUrl('/budgets'), () => (fail ? errorResponse(403, 'FORBIDDEN') : undefined)),
    );
    const { user } = await renderBudgets();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar os orçamentos.',
    );
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await field('Mercado')).toHaveValue('500,00');
  });
});
