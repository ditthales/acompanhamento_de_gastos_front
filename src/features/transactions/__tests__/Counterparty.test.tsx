import { notifications } from '@mantine/notifications';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { db } from '@/test/db';
import { makeSettlement, makeTransaction, mockId } from '@/test/factories';
import { personCycleBalances } from '@/test/person-balances';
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

const { partner, friend } = SEED.people;
const { open } = SEED.cycles;
type User = ReturnType<typeof userEvent.setup>;

function openApp(path: string) {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  render(<App sessionStore={store} queryClient={createQueryClient()} />);
  return { user };
}

async function openForm() {
  const { user } = openApp(`/ciclos/${open}?dialog=lancamento`);
  const dialog = await screen.findByRole('dialog', { name: 'Novo lançamento' });
  await waitFor(() =>
    expect(within(dialog).getByRole('combobox', { name: 'Ciclo' })).toHaveValue('dez-26-jan-27'),
  );
  return { user, dialog };
}

const field = (dialog: HTMLElement, name: string) =>
  within(dialog).queryByRole('combobox', { name });

async function pick(user: User, dialog: HTMLElement, label: string, option: string) {
  await user.click(await within(dialog).findByRole('combobox', { name: label }));
  await user.click(await screen.findByRole('option', { name: option }));
}

async function fill(user: User, dialog: HTMLElement, description: string) {
  await user.type(within(dialog).getByRole('textbox', { name: /^Valor/ }), '500');
  await user.type(within(dialog).getByRole('textbox', { name: /^Descrição/ }), description);
  await user.click(within(dialog).getByRole('button', { name: 'Mais opções' }));
}

/** Um lançamento em aberto com a pessoa, fora de cartão. */
function entry(type: 'income' | 'expense', description: string, person: string) {
  const id = mockId('transaction', 127);
  db.transactions.push({
    ...makeTransaction({
      id,
      cycle_id: open,
      type,
      description,
      amount_cents: 50000,
      my_amount_cents: 50000,
      account_id: null,
      settled_at: null,
      is_settled: false,
      counterparty_person_id: person,
    }),
    workspace_id: SEED_WS,
  });
  return id;
}

const balance = (personId: string) => personCycleBalances(SEED_WS, { personId, cycleId: open })[0]!;

describe('Receita e despesa com uma pessoa (FE-127)', () => {
  it('receita com "Quem paga" entra na conta da pessoa', async () => {
    const before = balance(partner).owed_cents;
    const { user, dialog } = await openForm();
    await user.click(within(dialog).getByRole('radio', { name: 'Receita' }));
    await fill(user, dialog, 'Mesada');
    await pick(user, dialog, 'Quem paga', 'Parceira');
    expect(within(dialog).getByText('O valor entra na conta dessa pessoa no ciclo.')).toBeVisible();
    expect(await axe(within(dialog).getByRole('form'))).toHaveNoViolations();
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(balance(partner).owed_cents).toBe(before + 50000));
  });

  it('despesa tem "Para quem", que some quando outra pessoa pagou e zera ao trocar o tipo', async () => {
    const before = balance(friend).i_owe_cents;
    const { user, dialog } = await openForm();
    await fill(user, dialog, 'Diarista');
    await pick(user, dialog, 'Para quem', 'Bruno');
    await user.click(within(dialog).getByRole('radio', { name: 'Receita' }));
    expect(field(dialog, 'Quem paga')).toHaveValue('');
    await user.click(within(dialog).getByRole('radio', { name: 'Despesa' }));

    await pick(user, dialog, 'Quem pagou', 'Parceira');
    await waitFor(() => expect(field(dialog, 'Para quem')).not.toBeInTheDocument());
    await pick(user, dialog, 'Quem pagou', 'Ana (eu)');
    await pick(user, dialog, 'Para quem', 'Bruno');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(balance(friend).i_owe_cents).toBe(before + 50000));
  });

  it('"Para quem" fica à vista, e no cartão explica por que não vale (FE-136)', async () => {
    const { user, dialog } = await openForm();
    expect(within(dialog).getByRole('button', { name: 'Mais opções' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    await pick(user, dialog, 'Para quem', 'Bruno');
    await pick(user, dialog, 'Conta', 'Inter');
    expect(field(dialog, 'Para quem')).toBeDisabled();
    expect(field(dialog, 'Para quem')).toHaveValue('');
    expect(
      within(dialog).getByText('No cartão, você paga a fatura, não uma pessoa.'),
    ).toBeVisible();
    expect(await axe(within(dialog).getByRole('form'))).toHaveNoViolations();
  });

  it('a lista diz de quem vem e para quem vai', async () => {
    entry('income', 'Mesada', partner);
    openApp(`/ciclos/${open}/lancamentos`);
    expect(await screen.findByRole('link', { name: /Mesada.*De Parceira/ })).toBeVisible();
  });

  it('quitado por um acerto: selo só leitura, e a edição explica como desfazer', async () => {
    const id = entry('income', 'Mesada', partner);
    db.settlements.push({
      ...makeSettlement({
        id: mockId('settlement', 9),
        person_id: partner,
        cycle_id: open,
        amount_cents: balance(partner).balance_cents,
      }),
      workspace_id: SEED_WS,
    });
    openApp(`/ciclos/${open}/lancamentos?dialog=editar&id=${id}`);
    const dialog = await screen.findByRole('dialog', { name: 'Editar lançamento' });
    expect(await within(dialog).findByText(/^Quitado por um acerto/)).toBeInTheDocument();
    expect(
      await screen.findByRole('link', { name: /Mesada.*De Parceira/, hidden: true }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Recebido: Mesada', hidden: true })).toBeNull();
    expect(screen.getAllByText((_, el) => el?.textContent === 'Recebido: Mesada')).not.toHaveLength(
      0,
    );
  });
});
