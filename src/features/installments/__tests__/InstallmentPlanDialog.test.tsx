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
  it('"Valor total" 3.367,51 em 12 mostra a 1ª com a diferença, somando o total', async () => {
    const { user, dialog } = await openFromInstallments();
    await user.click(within(dialog).getByRole('radio', { name: 'Valor total' }));
    await user.type(text(dialog, /Valor total da compra/), '3367,51');
    await user.type(text(dialog, /Número de parcelas/), '12');
    await waitFor(() =>
      expect(
        within(dialog).getByText(
          (_, el) =>
            el?.tagName === 'P' &&
            nbsp(el.textContent) === '1ª de R$ 280,69 + 11 de R$ 280,62 = R$ 3.367,51',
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
    expect(parcel).toMatchObject({ installment_number: 6, amount_cents: 28062 });
    const inter = cycleStatements(SEED_WS, SEED.cycles.open).find(
      (s) => s.account_id === SEED.accounts.inter,
    );
    expect(inter!.amount_cents).toBeGreaterThanOrEqual(28062);
  });

  it('R$ 100,00 em 3x: resumo e plano salvo têm os mesmos números', async () => {
    const { user, dialog } = await openFromInstallments();
    await fillBasics(user, dialog, 'Mochila');
    await user.click(within(dialog).getByRole('radio', { name: 'Valor total' }));
    await user.type(text(dialog, /Valor total da compra/), '100');
    await user.type(text(dialog, /Número de parcelas/), '3');
    expect(nbsp(dialog.textContent)).toContain('1ª de R$ 33,34 + 2 de R$ 33,33 = R$ 100,00');
    expect(nbsp(within(dialog).getByRole('region', { name: 'Resumo' }).textContent)).toContain(
      'Saldo devedor depois dela: R$ 66,66.',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Salvar compra' }));

    const link = await screen.findByRole('link', { name: 'Mochila' });
    const row = nbsp(screen.getAllByRole('row').find((r) => r.contains(link))!.textContent);
    // A tabela mostra a parcela do mês, que é a 1ª.
    expect(row).toContain('R$ 33,34');
    expect(row).toContain('R$ 66,66');
    const amounts = db.transactions
      .filter((t) => t.description === 'Mochila')
      .map((t) => t.amount_cents);
    expect(amounts).toEqual([3334, 3333]);
  });

  it('divisão exata: "3x de R$ 40,00"', async () => {
    const { user, dialog } = await openFromInstallments();
    await user.click(within(dialog).getByRole('radio', { name: 'Valor total' }));
    await user.type(text(dialog, /Valor total da compra/), '120');
    await user.type(text(dialog, /Número de parcelas/), '3');
    expect(nbsp(dialog.textContent)).toContain('3x de R$ 40,00 = R$ 120,00');
  });

  it('"A primeira parcela é diferente": as outras dividem o resto, e a sugestão corrige o que não fecha', async () => {
    const bodies = spyCreate();
    const { user, dialog } = await openFromInstallments();
    await fillBasics(user, dialog, 'Mesa');
    await user.click(within(dialog).getByRole('radio', { name: 'Valor total' }));
    await user.type(text(dialog, /Valor total da compra/), '100');
    await user.type(text(dialog, /Número de parcelas/), '4');
    await user.click(
      within(dialog).getByRole('checkbox', { name: 'A primeira parcela é diferente' }),
    );
    await user.type(text(dialog, /Valor da 1ª parcela/), '30');
    expect(nbsp(dialog.textContent)).toContain(
      'O mais perto é R$ 30,01 na 1ª e R$ 23,33 nas outras.',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Salvar compra' }));
    expect(bodies).toHaveLength(0);

    await user.click(within(dialog).getByRole('button', { name: /Usar R\$\s30,01 na 1ª/ }));
    expect(text(dialog, /Valor da 1ª parcela/)).toHaveValue('30,01');
    expect(nbsp(dialog.textContent)).toContain('1ª de R$ 30,01 + 3 de R$ 23,33 = R$ 100,00');
    expect(await axe(within(dialog).getByRole('form'))).toHaveNoViolations();
    await user.click(within(dialog).getByRole('button', { name: 'Salvar compra' }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({
      total_amount_cents: 10000,
      first_installment_amount_cents: 3001,
    });
  });

  it('primeira diferente sem valor bloqueia; com o valor da parcela, o total é a soma', async () => {
    const bodies = spyCreate();
    const { user, dialog } = await openFromInstallments();
    await fillBasics(user, dialog, 'Curso');
    await user.type(text(dialog, /Valor da parcela/), '30');
    await user.type(text(dialog, /Número de parcelas/), '3');
    await user.click(
      within(dialog).getByRole('checkbox', { name: 'A primeira parcela é diferente' }),
    );
    expect(text(dialog, /Valor das outras parcelas/)).toHaveValue('30');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar compra' }));
    expect(await within(dialog).findByText('Informe um valor maior que zero.')).toBeVisible();
    expect(bodies).toHaveLength(0);
    await user.type(text(dialog, /Valor da 1ª parcela/), '40');
    expect(nbsp(dialog.textContent)).toContain('1ª de R$ 40,00 + 2 de R$ 30,00 = R$ 100,00');
  });

  it('compra antiga que começa no meio: o saldo não conta a diferença da 1ª', async () => {
    const { user, dialog } = await openFromInstallments();
    await user.click(within(dialog).getByRole('radio', { name: 'Valor total' }));
    await user.type(text(dialog, /Valor total da compra/), '100');
    await user.type(text(dialog, /Número de parcelas/), '3');
    await payingAt(user, dialog, '2', '2026-12');
    expect(nbsp(within(dialog).getByRole('region', { name: 'Resumo' }).textContent)).toContain(
      'Saldo devedor depois dela: R$ 33,33.',
    );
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

  it('divisão manual: as partes são de cada parcela, e a primeira diferente segue a proporção (FE-128)', async () => {
    const bodies = spyCreate();
    const { user, dialog } = await openFromInstallments();
    await fillBasics(user, dialog, 'Geladeira');
    await user.type(text(dialog, /Valor da parcela/), '300');
    await user.type(text(dialog, /Número de parcelas/), '10');
    await user.click(within(dialog).getByRole('radio', { name: 'Manual' }));
    expect(
      within(dialog).getByText('Informe a parte de cada pessoa em cada parcela.'),
    ).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar pessoa' }));
    await user.click(within(dialog).getByRole('combobox', { name: 'Pessoa' }));
    await user.click(await screen.findByRole('option', { name: 'Parceira' }));
    await user.type(text(dialog, 'Valor de Parceira'), '120');

    await user.click(
      within(dialog).getByRole('checkbox', { name: 'A primeira parcela é diferente' }),
    );
    expect(within(dialog).getByText(/dividida na mesma proporção/)).toBeVisible();
    await user.type(text(dialog, /Valor da 1ª parcela/), '400');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar compra' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({
      installment_amount_cents: 30000,
      first_installment_amount_cents: 40000,
      shares: [{ person_id: SEED.people.partner, amount_cents: 12000 }],
    });
    expect(bodies[0]).not.toHaveProperty('split_rule_id');
    await waitFor(() =>
      expect(db.transactions.find((x) => x.description === 'Geladeira')).toMatchObject({
        installment_number: 1,
        shares: [{ person_name: 'Parceira', amount_cents: 16000 }],
        my_amount_cents: 24000,
      }),
    );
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
