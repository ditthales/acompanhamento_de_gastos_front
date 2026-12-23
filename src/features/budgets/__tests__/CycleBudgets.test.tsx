import { notifications } from '@mantine/notifications';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { db } from '@/test/db';
import { errorOnce } from '@/test/errors';
import { makeCategory, makeTransaction, mockId } from '@/test/factories';
import { cycleBudgets } from '@/test/handlers/budgets';
import { categoryTotals } from '@/test/handlers/cycle-views';
import { asViewer } from '@/test/roles';
import { SEED, SEED_WS } from '@/test/seed';
import { createChannelHub } from '@/test/session';

const cat = (n: number) => mockId('category', n);
const [MARKET, HOUSE, TRANSPORT, TRAVEL, EATING, UBER] = [1, 2, 3, 5, 7, 11].map(cat) as [
  string,
  string,
  string,
  string,
  string,
  string,
];

let store: SessionStore;
afterEach(() => {
  store.stop();
  notifications.cleanQueue();
});

const setBudget = (category_id: string, amount_cents: number, cycle_id: string | null = null) =>
  db.budgets.push({ workspace_id: SEED_WS, category_id, cycle_id, amount_cents });

async function renderPanel(cycleId: string = SEED.cycles.open) {
  window.history.replaceState(null, '', `/ciclos/${cycleId}`);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={createQueryClient()} />);
  await screen.findByRole('region', { name: 'Resumo do mês' });
  return { user, ...utils };
}

const block = () => screen.findByRole('region', { name: 'Orçamentos' });
const rows = async () =>
  within(await within(await block()).findByRole('list', { name: 'Orçamentos' })).getAllByRole(
    'listitem',
  );
const money = (cents: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
    .format(cents / 100)
    .replace(/\s/g, ' ');

/** Lança uma despesa em Comer fora pelo formulário do cabeçalho. */
async function addMeal(user: ReturnType<typeof userEvent.setup>, value: string) {
  await user.click(screen.getByRole('button', { name: 'Novo lançamento' }));
  const dialog = await screen.findByRole('dialog', { name: 'Novo lançamento' });
  await waitFor(() =>
    expect(within(dialog).getByRole('combobox', { name: 'Ciclo' })).toHaveValue('dez-26-jan-27'),
  );
  await user.type(within(dialog).getByRole('textbox', { name: 'Descrição' }), 'Pizza');
  await user.type(within(dialog).getByRole('textbox', { name: 'Categoria' }), 'CF{Enter}');
  await user.type(within(dialog).getByRole('textbox', { name: 'Valor' }), `${value}{Enter}`);
  await waitFor(() => expect(dialog).not.toBeInTheDocument());
}

describe('Orçamentos no painel (FE-091)', () => {
  it('passou, perto e tranquilo, com valores, texto do estado e barra legível', async () => {
    setBudget(TRAVEL, 100000);
    setBudget(MARKET, 50000);
    setBudget(HOUSE, 50000);
    const { container } = await renderPanel();
    const [over, near, ok] = await rows();
    expect(over).toHaveTextContent('Casa');
    expect(over).toHaveTextContent('R$ 650,00 de R$ 500,00');
    expect(over).toHaveTextContent('passou R$ 150,00');
    expect(near).toHaveTextContent('Mercado');
    expect(near).toHaveTextContent('restam R$ 47,70');
    expect(ok).toHaveTextContent('Viagem');
    expect(ok).toHaveTextContent('R$ 0,00 de R$ 1.000,00');

    // 130%: o leitor de tela ouve os valores, e a barra não passa da trilha.
    const meter = within(over!).getByRole('meter', { name: 'Orçamento de Casa' });
    expect(meter.getAttribute('aria-valuetext')!.replace(/\s/g, ' ')).toBe(
      'R$ 650,00 de R$ 500,00, passou R$ 150,00',
    );
    expect(meter).toHaveAttribute('aria-valuenow', '50000');
    expect(meter).toHaveAttribute('aria-valuemax', '50000');
    expect(within(meter).getByTestId('budget-fill')).toHaveStyle({ width: '100%' });
    expect(within(near!).getByTestId('budget-fill')).toHaveStyle({ width: '90.5%' });
    expect(await axe(container)).toHaveNoViolations();
  });

  it('limite 0: com gasto passou, sem gasto não', async () => {
    setBudget(MARKET, 0);
    setBudget(TRAVEL, 0);
    await renderPanel();
    const [over, ok] = await rows();
    expect(over).toHaveTextContent('passou R$ 452,30');
    expect(within(over!).getByTestId('budget-fill')).toHaveStyle({ width: '100%' });
    expect(ok).toHaveTextContent('restam R$ 0,00');
    expect(within(ok!).getByTestId('budget-fill')).toHaveStyle({ width: '0%' });
  });

  it('gastar exatamente o limite diz que chegou nele', async () => {
    setBudget(HOUSE, 65000);
    await renderPanel();
    expect((await rows())[0]).toHaveTextContent('chegou ao limite');
  });

  it('mostra 5 e abre o resto no lugar', async () => {
    for (let n = 1; n <= 7; n += 1) {
      const category = makeCategory({ id: cat(50 + n), code: `X${n}`, name: `Extra ${n}` });
      db.categories.push({ ...category, workspace_id: SEED_WS });
      setBudget(category.id, 1000);
    }
    const { user } = await renderPanel();
    expect(await rows()).toHaveLength(5);
    const more = screen.getByRole('button', { name: 'Ver todos os 7' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    await user.click(more);
    expect(await rows()).toHaveLength(7);
    await user.click(screen.getByRole('button', { name: 'Ver menos' }));
    expect(await rows()).toHaveLength(5);
  });

  it('clicar abre os lançamentos da categoria neste ciclo, com as subcategorias', async () => {
    setBudget(TRANSPORT, 60000);
    const { user } = await renderPanel();
    await user.click(within((await rows())[0]!).getByRole('link', { name: /Transporte/ }));
    await waitFor(() =>
      expect(window.location.pathname).toBe(`/ciclos/${SEED.cycles.open}/lancamentos`),
    );
    expect(window.location.search).toBe(`?category_id=${TRANSPORT}`);
    expect(await screen.findByText('Uber mãe')).toBeVisible();
  });

  it('os valores são os de "Só meu" do gráfico por categoria', async () => {
    db.transactions.push({
      ...makeTransaction({ category_id: UBER, amount_cents: 5000, my_amount_cents: 3000 }),
      workspace_id: SEED_WS,
    });
    [MARKET, TRANSPORT, EATING].forEach((id) => setBudget(id, 100000));
    await renderPanel();
    const chart = categoryTotals(SEED_WS, SEED.cycles.open, { share: 'mine', groupBy: 'parent' });
    for (const row of await rows()) {
      const item = chart.items.find((i) => row.textContent.includes(i.name))!;
      expect(row).toHaveTextContent(`${money(item.my_amount_cents)} de R$ 1.000,00`);
    }
    const { totals } = cycleBudgets(SEED_WS, SEED.cycles.open);
    expect(await block()).toHaveTextContent(
      `No total, ${money(totals.spent_cents)} de R$ 3.000,00`,
    );
  });

  it('avisa ao passar do limite, uma vez só', async () => {
    setBudget(EATING, 15000);
    const { user } = await renderPanel();
    expect((await rows())[0]).toHaveTextContent('restam R$ 6,00');

    await addMeal(user, '46');
    expect(
      await screen.findByText('Pizza lançado. Comer fora passou do limite em R$ 40,00.'),
    ).toBeVisible();
    expect((await rows())[0]).toHaveTextContent('passou R$ 40,00');

    notifications.clean();
    await addMeal(user, '10');
    expect(await screen.findByText('Pizza lançado')).toBeVisible();
    expect(screen.queryByText(/passou do limite em/)).not.toBeInTheDocument();
  });

  it('sem os orçamentos no cache, salvar não avisa', async () => {
    setBudget(EATING, 15000);
    errorOnce('GET', '/cycles/:id/budgets', 403, 'FORBIDDEN');
    const { user } = await renderPanel();
    expect(await within(await block()).findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar os orçamentos.',
    );
    await addMeal(user, '46');
    expect(await screen.findByText('Pizza lançado')).toBeVisible();
  });

  it('ciclo fechado não mostra um padrão criado depois', async () => {
    setBudget(MARKET, 40000, SEED.cycles.closed);
    setBudget(HOUSE, 50000);
    await renderPanel(SEED.cycles.closed);
    const items = await rows();
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveTextContent('Mercado');
  });

  it('sem limites, só quem pode editar vê o atalho', async () => {
    const { unmount } = await renderPanel();
    expect(
      await within(await block()).findByRole('link', { name: 'Definir limites' }),
    ).toHaveAttribute('href', '/cadastros/orcamentos');
    unmount();
    store.stop();

    asViewer();
    await renderPanel();
    await screen.findByRole('region', { name: 'Checklist' });
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Orçamentos' })).not.toBeInTheDocument(),
    );
  });
});
