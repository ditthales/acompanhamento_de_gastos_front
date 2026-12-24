import { notifications } from '@mantine/notifications';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { formatMoney } from '@/lib/money';
import { db } from '@/test/db';
import { errorOnce } from '@/test/errors';
import { mockId } from '@/test/factories';
import { cycleBudgets } from '@/test/handlers/budgets';
import { cycleSummary } from '@/test/handlers/cycle-views';
import { asViewer } from '@/test/roles';
import { SEED, SEED_WS } from '@/test/seed';
import { createChannelHub } from '@/test/session';

const [MARKET, TRANSPORT, TRAVEL, UBER] = [1, 3, 5, 11].map((n) => mockId('category', n)) as [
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

const region = (name: string) => screen.findByRole('region', { name });
/** A linha da lista em que está o link com esse nome. */
const rowOf = async (section: string, link: string | RegExp) => {
  const area = within(await region(section));
  await area.findByRole('link', { name: link });
  return area
    .getAllByRole('listitem')
    .find((row) => within(row).queryByRole('link', { name: link }) !== null)!;
};
const budgetRow = (name: string) => rowOf('Orçamentos', new RegExp(name));
const checklistRow = (name: string) => rowOf('Checklist', `Orçamento de ${name}`);
const money = (cents: number) => formatMoney(cents).replace(/\s/g, ' ');
const pendingExpense = () => cycleSummary(SEED_WS, SEED.cycles.open).pending_expense_cents;

describe('Reserva dos orçamentos no ciclo (FE-126)', () => {
  it('entra no A pagar, no checklist e na pizza só com o que falta gastar', async () => {
    const before = pendingExpense();
    setBudget(MARKET, 50000); // gastou 452,30
    const { container } = await renderPanel();

    const summary = await region('Resumo do mês');
    expect(await within(summary).findByText(money(before + 4770))).toBeVisible();
    expect(summary).toHaveTextContent('A pagar inclui R$ 47,70 reservados nos orçamentos.');

    const row = await checklistRow('Mercado');
    expect(row).toHaveTextContent('Reservado. Gastou R$ 452,30 de R$ 500,00');
    expect(row).toHaveTextContent('R$ 47,70');
    expect(within(row).queryByRole('checkbox')).not.toBeInTheDocument();
    expect(within(row).getByRole('link')).toHaveAttribute(
      'href',
      `/ciclos/${SEED.cycles.open}/lancamentos?category_id=${MARKET}`,
    );

    expect(await region('Orçamentos')).toHaveTextContent('Ainda reservado nas despesas: R$ 47,70.');
    const charts = await region('Gastos por categoria');
    expect(await within(charts).findByText('Reservado em orçamentos')).toBeVisible();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('sem orçamento ou com ele esgotado, não aparece nada de reserva', async () => {
    setBudget(MARKET, 40000);
    await renderPanel();
    expect(await budgetRow('Mercado')).toHaveTextContent('passou R$ 52,30');
    expect(screen.queryByText(/reservado/i)).not.toBeInTheDocument();
  });

  it('fecha pelo checklist, atualiza o resumo e desfaz', async () => {
    const before = pendingExpense();
    setBudget(TRAVEL, 100000);
    const { user } = await renderPanel();
    const summary = await region('Resumo do mês');
    expect(await within(summary).findByText(money(before + 100000))).toBeVisible();

    await user.click(
      within(await checklistRow('Viagem')).getByRole('button', {
        name: 'Fechar orçamento de Viagem',
      }),
    );
    expect(await within(summary).findByText(money(before))).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Orçamento de Viagem' })).not.toBeInTheDocument();
    expect(await budgetRow('Viagem')).toHaveTextContent('fechado');

    expect(
      await screen.findByText('Orçamento de Viagem fechado. Só o gasto real conta neste ciclo.'),
    ).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Desfazer' }));
    expect(await within(summary).findByText(money(before + 100000))).toBeVisible();
  });

  it('fecha e reabre pela lista, só neste ciclo, com o teclado', async () => {
    setBudget(TRAVEL, 100000);
    const { user } = await renderPanel();
    within(await budgetRow('Viagem'))
      .getByRole('button', { name: 'Fechar orçamento de Viagem' })
      .focus();
    await user.keyboard('{Enter}');
    const reopen = await within(await region('Orçamentos')).findByRole('button', {
      name: 'Reabrir orçamento de Viagem',
    });
    expect(window.location.pathname).toBe(`/ciclos/${SEED.cycles.open}`);
    expect(cycleBudgets(SEED_WS, SEED.cycles.planned).totals.reserved_cents).toBe(100000);

    await user.click(reopen);
    expect(await checklistRow('Viagem')).toHaveTextContent('R$ 1.000,00');
    expect(await budgetRow('Viagem')).toHaveTextContent('restam R$ 1.000,00');
  });

  it('o reservado da subcategoria sai do reservado da principal', async () => {
    setBudget(TRANSPORT, 60000);
    setBudget(UBER, 15000);
    const { items, totals } = cycleBudgets(SEED_WS, SEED.cycles.open);
    const parent = items.find((i) => i.category_id === TRANSPORT)!;
    expect(totals.reserved_cents).toBe(parent.remaining_cents);
    await renderPanel();
    expect(await checklistRow('Transporte')).toHaveTextContent(
      'Outros R$ 150,00 estão nos orçamentos das subcategorias',
    );
    expect(await region('Resumo do mês')).toHaveTextContent(
      `A pagar inclui ${money(totals.reserved_cents)} reservados`,
    );
  });

  it('erro ao fechar avisa, e nada muda', async () => {
    setBudget(TRAVEL, 100000);
    const { user } = await renderPanel();
    errorOnce('POST', '/cycles/:id/budgets/:categoryId/close', 409, 'CYCLE_CLOSED');
    await user.click(
      within(await checklistRow('Viagem')).getByRole('button', { name: /^Fechar orçamento/ }),
    );
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(await checklistRow('Viagem')).toBeVisible();
  });

  it('viewer vê a reserva sem as ações, e ciclo fechado não reserva nada', async () => {
    setBudget(TRAVEL, 100000);
    setBudget(TRAVEL, 100000, SEED.cycles.closed);
    asViewer();
    const { unmount } = await renderPanel();
    expect(within(await checklistRow('Viagem')).queryByRole('button')).not.toBeInTheDocument();
    expect(within(await budgetRow('Viagem')).queryByRole('button')).not.toBeInTheDocument();
    unmount();
    store.stop();

    await renderPanel(SEED.cycles.closed);
    expect(within(await budgetRow('Viagem')).queryByRole('button')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(/reservado/i)).not.toBeInTheDocument());
  });
});
