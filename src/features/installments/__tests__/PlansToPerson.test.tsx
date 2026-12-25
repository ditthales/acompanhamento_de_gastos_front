import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { notifications } from '@mantine/notifications';
import { afterEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createQueryClient } from '@/api/query-client';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { db } from '@/test/db';
import { makePlan, mockId } from '@/test/factories';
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

const IPHONE = mockId('plan', 91);
const { partner } = SEED.people;

function renderAt(path: string) {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  render(<App sessionStore={store} queryClient={createQueryClient()} />);
  return { user };
}

/** A Parceira pagou o iPhone à vista: devolvo 24x de R$ 300, todo dia 10, a partir de dez/26. */
function seedIphone() {
  db.plans.push({
    ...makePlan({
      id: IPHONE,
      description: 'iPhone',
      account_id: null,
      account_name: null,
      counterparty_person_id: partner,
      due_day: 10,
      category_id: null,
      installment_amount_cents: 30000,
      total_amount_cents: null,
      installments_count: 24,
      first_reference_month: '2026-12-01',
      last_reference_month: '2028-11-01',
      purchase_date: null,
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

const text = (root: HTMLElement, name: string | RegExp) =>
  within(root).getByRole('textbox', { name });
const combo = (root: HTMLElement, name: RegExp) => within(root).getByRole('combobox', { name });

async function pick(user: User, root: HTMLElement, name: RegExp, option: string) {
  await user.click(combo(root, name));
  // O filtro de local da página também tem opções: aqui valem as da lista aberta.
  const list = await screen.findByRole('listbox', { name });
  await user.click(within(list).getByRole('option', { name: option }));
}

async function openForm() {
  const { user } = renderAt('/prestacoes?dialog=parcelado');
  const dialog = await screen.findByRole('dialog', { name: 'Nova compra parcelada' });
  await within(dialog).findByRole('form', { name: 'Nova compra parcelada' });
  return { user, dialog };
}

describe('Prestação para uma pessoa (FE-136)', () => {
  it('cadastra 24x para a pessoa, sem local, e a lista diz para quem', async () => {
    const bodies = spy('POST', '/installment-plans');
    const { user, dialog } = await openForm();
    expect(within(dialog).queryByRole('textbox', { name: 'Dia do pagamento' })).toBeNull();

    await user.click(text(dialog, /Descrição/));
    await user.paste('iPhone');
    await pick(user, dialog, /Para quem/, 'Parceira');
    expect(within(dialog).getByText('Opcional. De onde sai o dinheiro.')).toBeVisible();
    await user.click(text(dialog, /Valor da parcela/));
    await user.paste('300,00');
    await user.click(text(dialog, /Número de parcelas/));
    await user.paste('24');
    await user.type(text(dialog, 'Dia do pagamento'), '10');
    expect(await axe(within(dialog).getByRole('form'))).toHaveNoViolations();
    await user.click(within(dialog).getByRole('button', { name: 'Salvar compra' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({
      id: expect.any(String) as string,
      description: 'iPhone',
      counterparty_person_id: partner,
      due_day: 10,
      category_id: null,
      installments_count: 24,
      installment_amount_cents: 30000,
      first_reference_month: '2026-12-01',
      purchase_date: null,
    });
    const table = await screen.findByRole('table', { name: 'Prestações do mês' });
    const row = await within(table).findByRole('row', { name: /iPhone/ });
    expect(within(row).getByText('Para Parceira')).toBeVisible();
    expect(within(row).getByText('1/24')).toBeVisible();
  }, 15_000);

  it('sem pessoa o local é obrigatório, e no cartão não há para quem', async () => {
    const { user, dialog } = await openForm();
    await user.click(within(dialog).getByRole('button', { name: 'Salvar compra' }));
    expect(await within(dialog).findByText('Escolha o local ou para quem.')).toBeVisible();

    await pick(user, dialog, /Para quem/, 'Parceira');
    expect(within(dialog).queryByText('Escolha o local ou para quem.')).toBeNull();
    await pick(user, dialog, /Local/, 'Inter');
    expect(combo(dialog, /Para quem/)).toBeDisabled();
    expect(combo(dialog, /Para quem/)).toHaveValue('');
    expect(
      within(dialog).getByText('No cartão, você paga a fatura, não uma pessoa.'),
    ).toBeVisible();
    expect(within(dialog).queryByRole('textbox', { name: 'Dia do pagamento' })).toBeNull();
  }, 15_000);

  it('detalhe: leva à pessoa, e trocá-la por um local manda só isso', async () => {
    seedIphone();
    const bodies = spy('PATCH', `/installment-plans/${IPHONE}`);
    const { user } = renderAt(`/prestacoes/${IPHONE}`);
    await screen.findByRole('heading', { level: 1, name: 'iPhone' });
    expect(screen.getByRole('link', { name: 'Parceira' })).toHaveAttribute(
      'href',
      `/pessoas/${partner}`,
    );
    expect(screen.getByText('dia 10')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Editar' }));
    const form = await screen.findByRole('form', { name: 'Editar parcelamento' });
    await waitFor(() => expect(combo(form, /Para quem/)).toHaveValue('Parceira'));
    await pick(user, form, /Local/, 'Inter');
    await user.click(within(form).getByRole('button', { name: 'Salvar mudanças' }));
    await waitFor(() =>
      expect(bodies).toEqual([{ counterparty_person_id: null, account_id: SEED.accounts.inter }]),
    );
    expect(await screen.findByText('Inter')).toBeVisible();
    expect(screen.queryByText('dia 10')).toBeNull();
  }, 15_000);

  it('por credor: a pessoa é a credora e leva à conta dela', async () => {
    seedIphone();
    renderAt('/prestacoes/credores');
    const table = await screen.findByRole('table', { name: 'Saldo devedor por credor' });
    const link = within(table).getByRole('link', { name: 'Ver a conta de Parceira' });
    expect(link).toHaveAttribute('href', `/pessoas/${partner}`);
    expect(within(table).getByRole('row', { name: /Parceira Pessoa/ })).toBeVisible();
  });

  it('"É parcelado?" leva para quem do lançamento', async () => {
    const { user } = renderAt(`/ciclos/${SEED.cycles.open}?dialog=lancamento`);
    const entry = await screen.findByRole('dialog', { name: 'Novo lançamento' });
    fireEvent.change(text(entry, /^Descrição/), { target: { value: 'iPhone' } });
    // À vista, sem abrir "Mais opções".
    await pick(user, entry, /Para quem/, 'Parceira');
    await user.click(within(entry).getByRole('button', { name: 'É parcelado?' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nova compra parcelada' });
    await waitFor(() => expect(combo(dialog, /Para quem/)).toHaveValue('Parceira'));
    expect(text(dialog, /Descrição/)).toHaveValue('iPhone');
  }, 15_000);
});
