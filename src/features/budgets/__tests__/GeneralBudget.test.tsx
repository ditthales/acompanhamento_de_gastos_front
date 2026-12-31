import { notifications } from '@mantine/notifications';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { db } from '@/test/db';
import { makeTransaction, mockId } from '@/test/factories';
import { cycleBudgets } from '@/test/handlers/budgets';
import { asViewer } from '@/test/roles';
import { SEED, SEED_WS } from '@/test/seed';
import { createChannelHub } from '@/test/session';

const UBER = mockId('category', 11);
const TRANSPORT = mockId('category', 3);

let store: SessionStore;
afterEach(() => {
  store.stop();
  notifications.cleanQueue();
});

const setBudget = (
  category_id: string | null,
  amount_cents: number,
  cycle_id: string | null = null,
) => db.budgets.push({ workspace_id: SEED_WS, category_id, cycle_id, amount_cents });

/** Só estes gastos no ciclo aberto: R$ 70,00 avulsos (R$ 40,00 meus num deles), um recorrente e uma parcela. */
function spend() {
  db.transactions = db.transactions.filter((tx) => tx.cycle_id !== SEED.cycles.open);
  const add = (fields: Parameters<typeof makeTransaction>[0]) =>
    db.transactions.push({ ...makeTransaction(fields), workspace_id: SEED_WS });
  add({ description: 'Farmácia', category_id: null, amount_cents: 3000, my_amount_cents: 3000 });
  add({ description: 'Corrida', category_id: UBER, amount_cents: 8000, my_amount_cents: 4000 });
  add({
    description: 'Academia',
    category_id: null,
    amount_cents: 9900,
    my_amount_cents: 9900,
    recurring_template_id: mockId('recurring', 1),
  });
  add({
    description: 'Celular novo',
    category_id: null,
    amount_cents: 25000,
    my_amount_cents: 25000,
    installment_plan_id: mockId('plan', 1),
    installment_number: 2,
  });
}

function renderAt(path: string) {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  return { user, ...render(<App sessionStore={store} queryClient={createQueryClient()} />) };
}

/** O cadastro, com o ciclo aberto selecionado. */
async function renderBudgets(cycleId: string = SEED.cycles.open) {
  const utils = renderAt(`/ciclos/${cycleId}`);
  await utils.user.click(await screen.findByRole('link', { name: 'Cadastros' }));
  await utils.user.click(await screen.findByRole('tab', { name: 'Orçamentos' }));
  await screen.findByRole('heading', { name: 'Orçamentos', level: 1 });
  return utils;
}

const general = () => screen.findByRole('region', { name: 'Gastos gerais' });
const field = () => screen.findByRole('textbox', { name: 'Limite de Gastos gerais' });
const saved = (cycleId: string | null = null) =>
  db.budgets.find((b) => b.category_id === null && b.cycle_id === cycleId)?.amount_cents;
const panel = (name: string) => screen.findByRole('region', { name });

describe('Orçamento geral (FE-180)', () => {
  it('no cadastro, vem antes das categorias, com o gasto mesmo sem limite', async () => {
    spend();
    setBudget(TRANSPORT, 50000);
    const { user, container } = await renderBudgets();
    // A corrida é de Transporte, que tem limite.
    expect(await within(await general()).findByText('Gastou R$ 30,00')).toBeVisible();
    expect(await general()).toHaveTextContent('Recorrentes e parcelas não entram.');
    expect(await axe(container)).toHaveNoViolations();

    await user.type(await field(), '800{Enter}');
    await waitFor(() => expect(saved()).toBe(80000));
    expect(await screen.findByText('Limite de Gastos gerais salvo.')).toBeInTheDocument();

    // Sem o limite de Transporte, a corrida passa para o geral.
    await user.clear(screen.getByRole('textbox', { name: 'Limite de Transporte' }));
    await user.tab();
    expect(await within(await general()).findByText('Gastou R$ 70,00')).toBeVisible();

    await user.clear(await field());
    await user.tab();
    await waitFor(() => expect(saved()).toBeUndefined());
  });

  it('exceção de um ciclo e volta ao padrão', async () => {
    setBudget(null, 80000);
    const { user } = await renderBudgets();
    expect(await screen.findByText('Nenhuma categoria com limite')).toBeVisible();
    await user.click(await screen.findByRole('radio', { name: 'Só dez-26-jan-27' }));
    await user.type(await field(), '500{Enter}');
    await waitFor(() => expect(saved(SEED.cycles.open)).toBe(50000));
    expect(saved()).toBe(80000);
    await user.click(
      await screen.findByRole('button', { name: /^Voltar Gastos gerais ao padrão de R\$/ }),
    );
    await waitFor(() => expect(saved(SEED.cycles.open)).toBeUndefined());
  });

  it('viewer só vê a linha se houver limite', async () => {
    asViewer();
    await renderBudgets();
    expect(await screen.findByText('Nenhum limite ainda')).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Gastos gerais' })).not.toBeInTheDocument();
  });

  it('no painel, abre os lançamentos que contam nele, com o mesmo total', async () => {
    spend();
    setBudget(null, 80000);
    const { user } = renderAt(`/ciclos/${SEED.cycles.open}`);
    const row = within(await panel('Orçamentos'));
    const link = await row.findByRole('link', { name: /Gastos gerais/ });
    expect(await panel('Orçamentos')).toHaveTextContent('R$ 70,00 de R$ 800,00');
    expect(await panel('Orçamentos')).toHaveTextContent('restam R$ 730,00');

    await user.click(link);
    expect(await screen.findByText('Farmácia')).toBeVisible();
    expect(window.location.search).toBe('?budget=general&share=mine');
    expect(screen.getByText('Corrida')).toBeVisible();
    expect(screen.queryByText('Academia')).not.toBeInTheDocument();
    expect(screen.queryByText('Celular novo')).not.toBeInTheDocument();
    expect(screen.getAllByText('R$ 70,00')[0]).toBeVisible();

    await user.click(screen.getByRole('button', { name: /tirar este filtro/ }));
    expect(await screen.findByText('Academia')).toBeVisible();
    expect(window.location.search).toBe('?share=mine');
  });

  it('fecha pelo checklist só neste ciclo, e desfaz', async () => {
    spend();
    setBudget(null, 80000);
    const { user } = renderAt(`/ciclos/${SEED.cycles.open}`);
    const checklist = within(await panel('Checklist'));
    const link = await checklist.findByRole('link', { name: 'Orçamento de Gastos gerais' });
    expect(link).toHaveAttribute(
      'href',
      `/ciclos/${SEED.cycles.open}/lancamentos?budget=general&share=mine`,
    );
    await user.click(checklist.getByRole('button', { name: 'Fechar orçamento de Gastos gerais' }));
    await waitFor(() => expect(link).not.toBeInTheDocument());
    expect(await panel('Orçamentos')).toHaveTextContent('fechado');
    expect(cycleBudgets(SEED_WS, SEED.cycles.planned).totals.reserved_cents).toBe(80000);

    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));
    expect(
      await checklist.findByRole('link', { name: 'Orçamento de Gastos gerais' }),
    ).toBeVisible();
  });
});
