import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { notifications } from '@mantine/notifications';
import { afterEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createQueryClient } from '@/api/query-client';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { db } from '@/test/db';
import { makePlan, makeTransaction, mockId } from '@/test/factories';
import { SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

let store: SessionStore;
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
  notifications.clean();
  notifications.cleanQueue();
});

type User = ReturnType<typeof userEvent.setup>;

const LOAN = mockId('plan', 90);

function renderAt(path: string) {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  render(<App sessionStore={store} queryClient={createQueryClient()} />);
  return { user };
}

/** R$ 1.000 emprestados à Parceira em 10x de R$ 100, na 4ª parcela em dez/26, todo dia 5. */
function seedLoan() {
  db.plans.push({
    ...makePlan({
      id: LOAN,
      type: 'income',
      description: 'Empréstimo',
      account_id: null,
      account_name: null,
      counterparty_person_id: SEED.people.partner,
      due_day: 5,
      category_id: null,
      installment_amount_cents: 10000,
      first_installment_amount_cents: null,
      total_amount_cents: 100000,
      installments_count: 10,
      first_reference_month: '2026-09-01',
    }),
    workspace_id: SEED_WS,
  });
  db.transactions.push({
    ...makeTransaction({
      id: mockId('transaction', 904),
      type: 'income',
      cycle_id: SEED.cycles.open,
      account_id: null,
      category_id: null,
      counterparty_person_id: SEED.people.partner,
      description: 'Empréstimo',
      amount_cents: 10000,
      installment_plan_id: LOAN,
      installment_number: 4,
      installments_count: 10,
    }),
    workspace_id: SEED_WS,
  });
}

function spy(method: 'PATCH' | 'POST', suffix: string) {
  const bodies: Record<string, unknown>[] = [];
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    if (request.method !== method || !url.pathname.endsWith(suffix)) return;
    void request
      .clone()
      .json()
      .then((body) => bodies.push(body as Record<string, unknown>));
  });
  return bodies;
}

const text = (dialog: HTMLElement, name: string | RegExp) =>
  within(dialog).getByRole('textbox', { name });
const nbsp = (s: string | null | undefined) => s?.replace(/\u00a0/g, ' ');

async function pickPartner(user: User, dialog: HTMLElement) {
  await user.click(within(dialog).getByRole('combobox', { name: /Quem paga/ }));
  await user.click(await screen.findByRole('option', { name: /Parceira/ }));
}

async function openForm() {
  const { user } = renderAt('/prestacoes?tipo=receber');
  await user.click(await screen.findByRole('button', { name: 'Novo recebimento parcelado' }));
  const dialog = await screen.findByRole('dialog', { name: 'Novo recebimento parcelado' });
  await within(dialog).findByRole('form', { name: 'Novo recebimento parcelado' });
  return { user, dialog };
}

describe('Receber parcelado (FE-135)', () => {
  it('cadastra R$ 1.000 em 10x, na parcela 4, e a lista e o extrato da pessoa mostram', async () => {
    const bodies = spy('POST', '/installment-plans');
    const { user, dialog } = await openForm();
    // Sem local nem divisão: quem paga entra no lugar.
    expect(within(dialog).queryByRole('combobox', { name: /Local/ })).toBeNull();
    expect(within(dialog).queryByText('Divisão')).toBeNull();

    await user.click(text(dialog, /Descrição/));
    await user.paste('Empréstimo');
    await pickPartner(user, dialog);
    await user.click(within(dialog).getByRole('radio', { name: 'Valor total' }));
    await user.click(text(dialog, /Valor total a receber/));
    await user.paste('1000,00');
    await user.click(text(dialog, /Número de parcelas/));
    await user.paste('10');
    await user.click(within(dialog).getByRole('radio', { name: 'Já recebo' }));
    await user.click(text(dialog, 'Estou na parcela'));
    await user.paste('4');
    fireEvent.change(within(dialog).getByLabelText('em'), { target: { value: '2026-12' } });
    await user.click(text(dialog, 'Dia do pagamento'));
    await user.paste('5');
    expect(nbsp(within(dialog).getByRole('region', { name: 'Resumo' }).textContent)).toContain(
      'Falta receber depois dela: R$ 600,00.',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Salvar recebimento' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({
      id: expect.any(String) as string,
      type: 'income',
      description: 'Empréstimo',
      counterparty_person_id: SEED.people.partner,
      due_day: 5,
      category_id: null,
      installments_count: 10,
      total_amount_cents: 100000,
      current_installment: 4,
      current_reference_month: '2026-12-01',
      purchase_date: null,
    });
    const table = await screen.findByRole('table', { name: 'Recebimentos do mês' });
    expect(within(table).getByText('4/10')).toBeVisible();
    expect(within(table).getByText('Parceira')).toBeVisible();
  }, 15_000);

  it('pede quem paga e um dia que existe', async () => {
    const bodies = spy('POST', '/installment-plans');
    const { user, dialog } = await openForm();
    await user.type(text(dialog, 'Dia do pagamento'), '32');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar recebimento' }));
    expect(await within(dialog).findByText('Escolha quem paga.')).toBeVisible();
    expect(within(dialog).getByText('Use um dia de 1 a 31.')).toBeVisible();
    expect(await axe(within(dialog).getByRole('form'))).toHaveNoViolations();
    expect(bodies).toHaveLength(0);
  }, 15_000);

  it('separa o que eu pago do que eu recebo', async () => {
    seedLoan();
    const { user } = renderAt('/prestacoes');
    await screen.findByRole('table', { name: 'Prestações do mês' });
    expect(screen.queryByRole('link', { name: 'Empréstimo' })).toBeNull();

    await user.click(screen.getByRole('radio', { name: 'Eu recebo' }));
    const table = await screen.findByRole('table', { name: 'Recebimentos do mês' });
    expect(within(table).getByRole('link', { name: 'Empréstimo' })).toBeVisible();
    expect(within(table).queryByRole('link', { name: 'Notebook' })).toBeNull();
    expect(within(table).queryByRole('columnheader', { name: /Minha parte/ })).toBeNull();
    const totals = screen.getByRole('region', { name: /Totais dos recebimentos/ });
    expect(nbsp(totals.textContent)).toContain('R$ 100,00');
    expect(nbsp(totals.textContent)).toContain('R$ 600,00');
    expect(screen.queryByRole('link', { name: 'Projeção' })).toBeNull();
    expect(window.location.search).toBe('?tipo=receber');
    expect(await axe(screen.getByRole('main'))).toHaveNoViolations();
  }, 15_000);

  it('detalhe: quem paga leva à pessoa, e editar manda só o que mudou', async () => {
    seedLoan();
    const bodies = spy('PATCH', `/installment-plans/${LOAN}`);
    const { user } = renderAt(`/prestacoes/${LOAN}`);
    await screen.findByRole('heading', { level: 1, name: 'Empréstimo' });
    expect(screen.getByRole('link', { name: 'Parceira' })).toHaveAttribute(
      'href',
      `/pessoas/${SEED.people.partner}`,
    );
    expect(screen.getByText('dia 5')).toBeVisible();
    expect(screen.queryByText('Só meu')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Editar' }));
    const form = await screen.findByRole('form', { name: 'Editar parcelamento' });
    // O tipo não muda depois de criado.
    expect(within(form).queryByRole('radio', { name: 'Eu pago' })).toBeNull();
    const day = text(form, 'Dia do pagamento');
    await user.clear(day);
    await user.type(day, '10');
    await user.click(within(form).getByRole('button', { name: 'Salvar mudanças' }));
    await waitFor(() => expect(bodies).toEqual([{ due_day: 10 }]));
    expect(await screen.findByText('dia 10')).toBeVisible();
  }, 15_000);

  it('no lançamento, "É parcelado?" na receita leva quem paga e o valor', async () => {
    const { user } = renderAt(
      `/lancamentos?dialog=lancamento&lancar=receita&pessoa=${SEED.people.partner}&descricao=Emprestimo`,
    );
    const form = await screen.findByRole('form', { name: 'Novo lançamento' });
    expect(within(form).getByRole('radio', { name: 'Receita' })).toBeChecked();
    await user.click(within(form).getByRole('button', { name: /É parcelado/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Novo recebimento parcelado' });
    await within(dialog).findByRole('form', { name: 'Novo recebimento parcelado' });
    expect(text(dialog, /Descrição/)).toHaveValue('Emprestimo');
    await waitFor(() =>
      expect(within(dialog).getByRole('combobox', { name: /Quem paga/ })).toHaveValue('Parceira'),
    );
  }, 15_000);

  it('o extrato da pessoa mostra "4 de 10"', async () => {
    seedLoan();
    const { user } = renderAt(`/pessoas/${SEED.people.partner}`);
    await screen.findByRole('heading', { level: 1, name: 'Parceira' });
    await user.click(await screen.findByRole('button', { name: /dez-26-jan-27/ }));
    const paid = await screen.findByRole('list', { name: 'Parceira te paga' });
    const item = within(paid)
      .getAllByRole('listitem')
      .find((li) => within(li).queryByRole('link', { name: 'Empréstimo' }))!;
    expect(within(item).getByText('4 de 10')).toBeVisible();
  }, 15_000);
});
