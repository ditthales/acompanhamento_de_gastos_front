import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { notifications } from '@mantine/notifications';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createQueryClient } from '@/api/query-client';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { db } from '@/test/db';
import { cycleStatements } from '@/test/handlers/cycle-views';
import { SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

let store: SessionStore;
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
  vi.restoreAllMocks();
  notifications.clean();
  notifications.cleanQueue();
});

type User = ReturnType<typeof userEvent.setup>;

function renderAt(path: string) {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={createQueryClient()} />);
  return { user, ...utils };
}

/** Abre pela tela de Prestações (FE-060), no botão "Nova compra parcelada". */
async function openFromInstallments() {
  const utils = renderAt('/prestacoes');
  await screen.findByRole('table', { name: 'Prestações do mês' });
  await utils.user.click(screen.getByRole('button', { name: 'Nova compra parcelada' }));
  const dialog = await screen.findByRole('dialog', { name: 'Nova compra parcelada' });
  await within(dialog).findByRole('form', { name: 'Nova compra parcelada' });
  return { ...utils, dialog };
}

/** Grava os corpos dos `POST …/installment-plans`. */
function spyCreate() {
  const bodies: Record<string, unknown>[] = [];
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    if (request.method !== 'POST' || !url.pathname.endsWith('/installment-plans')) return;
    void request
      .clone()
      .json()
      .then((body) => bodies.push(body as Record<string, unknown>));
  });
  return bodies;
}

const text = (dialog: HTMLElement, name: string | RegExp) =>
  within(dialog).getByRole('textbox', { name });

async function fillBasics(user: User, dialog: HTMLElement, description = 'Notebook Dell') {
  await user.type(text(dialog, /Descrição/), description);
  await user.click(within(dialog).getByRole('combobox', { name: /Local/ }));
  const listbox = await screen.findByRole('listbox');
  await user.click(within(listbox).getByRole('option', { name: 'Inter' }));
}

async function payingAt(user: User, dialog: HTMLElement, current: string, month: string) {
  await user.click(within(dialog).getByRole('radio', { name: 'Já estou pagando' }));
  await user.type(text(dialog, 'Estou na parcela'), current);
  fireEvent.change(within(dialog).getByLabelText('em'), { target: { value: month } });
}

const nbsp = (s: string | null | undefined) => s?.replace(/\u00a0/g, ' ');

describe('Nova compra parcelada (FE-061)', () => {
  it('"Valor total" 3.367,51 em 12 mostra a parcela R$ 280,63 e a sobra de centavos', async () => {
    const { user, dialog } = await openFromInstallments();
    await user.click(within(dialog).getByRole('radio', { name: 'Valor total' }));
    await user.type(text(dialog, /Valor total da compra/), '3367,51');
    await user.type(text(dialog, /Número de parcelas/), '12');
    await waitFor(() =>
      expect(
        within(dialog).getByText(
          (_, el) =>
            nbsp(el?.textContent) === '12 × R$ 280,63 = R$ 3.367,56 (total informado R$ 3.367,51)',
        ),
      ).toBeVisible(),
    );
  });

  it('resumo de 6 de 12 em dez/26 com parcela R$ 280,63: termina em jun/27, saldo R$ 1.683,78', async () => {
    const { user, dialog } = await openFromInstallments();
    await user.type(text(dialog, /Valor da parcela/), '280,63');
    await user.type(text(dialog, /Número de parcelas/), '12');
    await payingAt(user, dialog, '6', '2026-12');
    const summary = within(dialog).getByRole('region', { name: 'Resumo' });
    expect(nbsp(summary.textContent)).toContain('Parcela 6 de 12 em dez/26, termina em jun/27.');
    expect(nbsp(summary.textContent)).toContain('Saldo devedor depois dela: R$ 1.683,78.');
    expect(await axe(within(dialog).getByRole('form'))).toHaveNoViolations();
  });

  it('"Já estou pagando" envia `current_installment` e `current_reference_month`, sem `first_reference_month`; a tela mostra 6/12 e a fatura recebe a parcela', async () => {
    const bodies = spyCreate();
    const { user, dialog } = await openFromInstallments();
    await fillBasics(user, dialog);
    await user.click(within(dialog).getByRole('radio', { name: 'Valor total' }));
    await user.type(text(dialog, /Valor total da compra/), '3367,51');
    await user.type(text(dialog, /Número de parcelas/), '12');
    await payingAt(user, dialog, '6', '2026-12');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar compra' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({
      description: 'Notebook Dell',
      account_id: SEED.accounts.inter,
      installments_count: 12,
      total_amount_cents: 336751,
      current_installment: 6,
      current_reference_month: '2026-12-01',
    });
    expect(bodies[0]).not.toHaveProperty('first_reference_month');
    expect(
      await screen.findByText('Notebook Dell criado: 2 parcela(s) lançada(s) nos ciclos abertos.'),
    ).toBeVisible();

    // A tela de Prestações mostra 6/12, como o resumo dizia.
    const link = await screen.findByRole('link', { name: 'Notebook Dell' });
    const row = screen
      .getAllByRole('row')
      .find((r) => within(r).queryByRole('link', { name: 'Notebook Dell' }))!;
    expect(link).toBeVisible();
    expect(within(row).getByText('6/12')).toBeVisible();
    // A parcela 6 entra na fatura do Inter no ciclo atual.
    const parcel = db.transactions.find(
      (t) => t.description === 'Notebook Dell' && t.cycle_id === SEED.cycles.open,
    );
    expect(parcel).toMatchObject({ installment_number: 6, amount_cents: 28063 });
    const inter = cycleStatements(SEED_WS, SEED.cycles.open).find(
      (s) => s.account_id === SEED.accounts.inter,
    );
    expect(inter!.amount_cents).toBeGreaterThanOrEqual(28063);
  });

  it('"Começa agora" envia o mês do ciclo atual', async () => {
    const bodies = spyCreate();
    const { user, dialog } = await openFromInstallments();
    await fillBasics(user, dialog, 'Bicicleta');
    await user.type(text(dialog, /Valor da parcela/), '150');
    await user.type(text(dialog, /Número de parcelas/), '10');
    expect(within(dialog).getByText('1ª parcela em dez/26, o mês do ciclo atual.')).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Salvar compra' }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({
      installment_amount_cents: 15000,
      first_reference_month: '2026-12-01',
    });
    expect(bodies[0]).not.toHaveProperty('current_installment');
  });

  it('parcela atual maior que o total bloqueia', async () => {
    const bodies = spyCreate();
    const { user, dialog } = await openFromInstallments();
    await fillBasics(user, dialog);
    await user.type(text(dialog, /Valor da parcela/), '100');
    await user.type(text(dialog, /Número de parcelas/), '12');
    await payingAt(user, dialog, '13', '2026-12');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar compra' }));
    expect(await within(dialog).findByText('A parcela não pode passar de 12.')).toBeVisible();
    expect(bodies).toHaveLength(0);
  });

  it('vindo do "É parcelado?" do lançamento (FE-051), os campos chegam preenchidos', async () => {
    const { user } = renderAt(`/ciclos/${SEED.cycles.open}?dialog=lancamento`);
    const entry = await screen.findByRole('dialog', { name: 'Novo lançamento' });
    await user.click(within(entry).getByRole('combobox', { name: 'Conta' }));
    await user.click(await screen.findByRole('option', { name: 'Nubank' }));
    await user.type(within(entry).getByRole('textbox', { name: 'Descrição' }), 'Geladeira');
    await user.type(within(entry).getByRole('textbox', { name: 'Valor' }), '450');
    await user.click(within(entry).getByRole('button', { name: 'É parcelado?' }));

    const dialog = await screen.findByRole('dialog', { name: 'Nova compra parcelada' });
    const form = await within(dialog).findByRole('form', { name: 'Nova compra parcelada' });
    expect(text(form, /Descrição/)).toHaveValue('Geladeira');
    expect(within(form).getByRole('combobox', { name: /Local/ })).toHaveValue('Nubank');
    expect(text(form, /Valor da parcela/)).toHaveValue('450,00');
    expect(screen.queryByRole('dialog', { name: 'Novo lançamento' })).toBeNull();
  });
});
