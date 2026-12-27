import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { onlineManager } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createQueryClient } from '@/api/query-client';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { formatMoney } from '@/lib/money';
import { db } from '@/test/db';
import { makeTransaction, mockId } from '@/test/factories';
import { wsUrl } from '@/test/handlers';
import { cycleSummary } from '@/test/handlers/cycle-views';
import { SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

let store: SessionStore;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-30T15:00:00Z') });
});
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
  onlineManager.setOnline(true);
  vi.useRealTimers();
});

const INTER = mockId('statement', 1);
/** A soma dos lançamentos do Inter no ciclo aberto. */
const PROJECTED = 26350;
const LATE = mockId('transaction', 90);
const EARLY = mockId('transaction', 91);
const statement = () => db.statements.find((s) => s.id === INTER)!;
const money = (cents: number) => formatMoney(cents).replace(/\s/g, ' ');

const addPurchase = (id: string, cycle_id: string, occurred_on: string, amount_cents: number) =>
  db.transactions.push({
    ...makeTransaction({
      id,
      cycle_id,
      occurred_on,
      amount_cents,
      description: id === LATE ? 'Padaria' : 'Livraria',
      account_id: SEED.accounts.inter,
    }),
    workspace_id: SEED_WS,
  });

const closeStatement = (closed_on: string, cents: number) =>
  Object.assign(statement(), { closed_on, closed_amount_cents: cents });

async function renderDashboard() {
  window.history.replaceState(null, '', `/ciclos/${SEED.cycles.open}`);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  render(<App sessionStore={store} queryClient={createQueryClient()} />);
  const section = await screen.findByRole('region', { name: 'Checklist' });
  await within(section).findByRole('list', { name: 'Despesas' });
  return { user, section };
}

const inter = (section: HTMLElement) =>
  within(section)
    .getAllByRole('listitem')
    .find((li) => within(li).queryByText('Inter') !== null)!;

async function choose(user: UserEvent, section: HTMLElement, action: string) {
  await user.click(within(section).getByRole('button', { name: 'Opções de Inter' }));
  await user.click(await screen.findByRole('menuitem', { name: action }));
}

async function openDialog(user: UserEvent, section: HTMLElement, action = 'Fechar fatura') {
  await choose(user, section, action);
  const dialog = await screen.findByRole('dialog', { name: 'Fechar a fatura Inter' });
  await within(dialog).findByLabelText(/Data do fechamento/);
  return dialog;
}

const dateField = (dialog: HTMLElement) => within(dialog).getByLabelText(/Data do fechamento/);
const amountField = (dialog: HTMLElement) =>
  within(dialog).getByRole('textbox', { name: /Valor da fatura/ });
const setDate = (dialog: HTMLElement, value: string) =>
  fireEvent.change(dateField(dialog), { target: { value } });
async function setAmount(user: UserEvent, dialog: HTMLElement, value: string) {
  await user.clear(amountField(dialog));
  await user.type(amountField(dialog), value);
}
async function submit(user: UserEvent, dialog: HTMLElement, name = 'Fechar fatura') {
  const button = within(dialog).getByRole('button', { name });
  await waitFor(() => expect(button).toBeEnabled());
  await user.click(button);
}

/** Grava as chamadas que fecham ou reabrem. */
function spyClose() {
  const calls: { method: string; body: unknown }[] = [];
  server.events.on('request:start', ({ request }) => {
    if (!new URL(request.url).pathname.endsWith('/close')) return;
    const entry = { method: request.method, body: undefined as unknown };
    calls.push(entry);
    void request
      .clone()
      .text()
      .then((text) => (entry.body = text ? (JSON.parse(text) as unknown) : undefined));
  });
  return calls;
}

describe('Fechar a fatura do cartão (FE-162)', () => {
  it('fecha antes do previsto com outro valor: a linha, o resumo e a conta mostram o real', async () => {
    const calls = spyClose();
    const { user, section } = await renderDashboard();
    const dialog = await openDialog(user, section);
    // Ainda não chegou a data prevista: começa em hoje, com a soma dos lançamentos.
    expect(dateField(dialog)).toHaveValue('2026-12-30');
    expect(within(dialog).getByText('Previsto: 03/01/2027')).toBeVisible();
    expect(amountField(dialog)).toHaveValue('263,50');
    expect(await within(dialog).findByText('Igual aos seus lançamentos.')).toBeVisible();

    setDate(dialog, '2026-12-29');
    await setAmount(user, dialog, '300');
    expect(within(dialog).getByRole('status')).toHaveTextContent(
      `${money(3650)} a mais que os seus lançamentos.`,
    );
    expect(await axe(dialog)).toHaveNoViolations();
    await submit(user, dialog);

    expect(await screen.findByText(/^Fatura Inter fechada em R\$\s300,00\.$/)).toBeVisible();
    expect(calls).toEqual([
      {
        method: 'POST',
        body: { closed_on: '2026-12-29', closed_amount_cents: 30000, move_transaction_ids: [] },
      },
    ]);
    await waitFor(() =>
      expect(inter(section)).toHaveTextContent(
        `Fechou em 29/12/2026, ${money(3650)} a mais que os lançamentos`,
      ),
    );
    expect(inter(section)).toHaveTextContent(money(30000));
    const summary = cycleSummary(SEED_WS, SEED.cycles.open);
    expect(
      await within(section).findByText(`Falta pagar ${money(summary.pending_expense_cents)}`),
    ).toBeVisible();
    // Fechar não paga.
    expect(within(section).getByRole('checkbox', { name: 'Marcar Inter como pago' })).toBeEnabled();
    const charts = screen.getByRole('region', { name: /por categoria/i });
    expect(await within(charts).findByText('Diferença das faturas fechadas')).toBeVisible();
  });

  it('a data prevista que já passou vem preenchida', async () => {
    statement().closing_date = '2026-12-28';
    const { user, section } = await renderDashboard();
    expect(dateField(await openDialog(user, section))).toHaveValue('2026-12-28');
  });

  it('compras do lado errado do fechamento mudam de fatura, e o valor acompanha até ser digitado', async () => {
    addPurchase(LATE, SEED.cycles.open, '2026-12-30', 5000);
    addPurchase(EARLY, SEED.cycles.planned, '2026-12-28', 7000);
    const calls = spyClose();
    const { user, section } = await renderDashboard();
    const dialog = await openDialog(user, section);
    setDate(dialog, '2026-12-29');
    const out = await within(dialog).findByRole('checkbox', {
      name: 'Passar Padaria, de 30/12/2026, para a próxima fatura',
    });
    const into = within(dialog).getByRole('checkbox', {
      name: 'Trazer Livraria, de 28/12/2026, para esta fatura',
    });
    expect(out).toBeChecked();
    expect(into).toBeChecked();
    expect(amountField(dialog)).toHaveValue('333,50');
    expect(await axe(dialog)).toHaveNoViolations();

    await user.click(into);
    expect(amountField(dialog)).toHaveValue('263,50');
    await setAmount(user, dialog, '260');
    expect(within(dialog).getByRole('status')).toHaveTextContent(`${money(350)} a menos`);
    await user.click(into);
    expect(amountField(dialog)).toHaveValue('260');
    expect(within(dialog).getByRole('status')).toHaveTextContent(`${money(7350)} a menos`);
    await submit(user, dialog);

    await screen.findByText(/^Fatura Inter fechada/);
    expect(calls[0]!.body).toEqual({
      closed_on: '2026-12-29',
      closed_amount_cents: 26000,
      move_transaction_ids: [LATE, EARLY],
    });
    expect(db.transactions.find((t) => t.id === LATE)!.cycle_id).toBe(SEED.cycles.planned);
    // Reabrir não traria as compras de volta, então não há "Desfazer".
    expect(screen.queryByRole('button', { name: 'Desfazer' })).not.toBeInTheDocument();
  });

  it('sem próximo ciclo aberto, as compras ficam e não têm caixa', async () => {
    addPurchase(LATE, SEED.cycles.open, '2026-12-30', 5000);
    db.cycles.find((c) => c.id === SEED.cycles.planned)!.status = 'closed';
    const { user, section } = await renderDashboard();
    const dialog = await openDialog(user, section);
    setDate(dialog, '2026-12-29');
    expect(await within(dialog).findByText('Padaria')).toBeVisible();
    expect(within(dialog).getByText(/Ficam nesta fatura/)).toBeVisible();
    expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument();
    expect(amountField(dialog)).toHaveValue('313,50');
  });

  it('data no futuro, depois do vencimento ou antes da fatura anterior: o motivo aparece no campo', async () => {
    statement().due_date = '2026-12-29';
    const calls = spyClose();
    const { user, section } = await renderDashboard();
    const dialog = await openDialog(user, section);
    const save = within(dialog).getByRole('button', { name: 'Fechar fatura' });
    expect(
      await within(dialog).findByText('O fechamento precisa ser antes do vencimento.'),
    ).toBeVisible();
    expect(save).toBeDisabled();
    setDate(dialog, '2026-12-31');
    expect(await within(dialog).findByText('A data não pode ser no futuro.')).toBeVisible();
    expect(save).toBeDisabled();

    db.statements.push({
      ...statement(),
      id: mockId('statement', 9),
      cycle_id: SEED.cycles.closed,
      closing_date: '2026-12-03',
    });
    setDate(dialog, '2026-12-02');
    expect(
      await within(dialog).findByText('O fechamento precisa ser depois do da fatura anterior.'),
    ).toBeVisible();
    setDate(dialog, '');
    await user.click(save);
    expect(await within(dialog).findByText('Data inválida.')).toBeVisible();
    expect(calls).toEqual([]);
  });

  it('sem valor não salva, e o erro do servidor aparece no diálogo', async () => {
    server.use(
      http.post(wsUrl('/statements/:id/close'), () =>
        HttpResponse.json(
          {
            error: {
              code: 'BUSINESS_RULE',
              message: 'x',
              details: [{ issue: 'transaction_not_movable' }],
            },
          },
          { status: 422 },
        ),
      ),
    );
    const { user, section } = await renderDashboard();
    const dialog = await openDialog(user, section);
    await user.clear(amountField(dialog));
    await submit(user, dialog);
    expect(await within(dialog).findByText('Informe o valor da fatura.')).toBeVisible();
    await user.type(amountField(dialog), '100');
    await submit(user, dialog);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'As compras desta fatura mudaram. Confira a lista e salve de novo.',
    );
    expect(statement().closed_on).toBeNull();
  });

  it('"Desfazer" reabre a fatura que acabou de fechar', async () => {
    const calls = spyClose();
    const { user, section } = await renderDashboard();
    await submit(user, await openDialog(user, section));
    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));
    await waitFor(() => expect(statement().closed_on).toBeNull());
    expect(calls.map((c) => c.method)).toEqual(['POST', 'DELETE']);
    await waitFor(() => expect(inter(section)).not.toHaveTextContent('Fechou em'));
  });

  it('corrigir abre com o que foi salvo, sem remarcar as compras que ficaram, e "Desfazer" volta', async () => {
    addPurchase(LATE, SEED.cycles.open, '2026-12-30', 5000);
    closeStatement('2026-12-29', 30000);
    const { user, section } = await renderDashboard();
    const dialog = await openDialog(user, section, 'Corrigir fechamento');
    expect(dateField(dialog)).toHaveValue('2026-12-29');
    expect(amountField(dialog)).toHaveValue('300,00');
    expect(await within(dialog).findByRole('checkbox', { name: /Padaria/ })).not.toBeChecked();
    await setAmount(user, dialog, '310');
    await submit(user, dialog, 'Salvar');
    await waitFor(() => expect(statement().closed_amount_cents).toBe(31000));
    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));
    await waitFor(() => expect(statement().closed_amount_cents).toBe(30000));
    expect(statement().closed_on).toBe('2026-12-29');
  });

  it('a fatura paga também fecha e reabre; ao reabrir, avisa que o pagamento continua', async () => {
    Object.assign(statement(), {
      settled_at: '2026-12-29T12:00:00Z',
      settled_amount_cents: PROJECTED,
    });
    closeStatement('2026-12-29', PROJECTED);
    const { user, section } = await renderDashboard();
    expect(inter(section)).toHaveTextContent('Fechou em 29/12/2026');
    expect(inter(section)).not.toHaveTextContent('que os lançamentos');
    await choose(user, section, 'Reabrir fatura');
    const dialog = await screen.findByRole('dialog', { name: 'Reabrir a fatura Inter?' });
    expect(dialog).toHaveTextContent('O pagamento registrado continua.');
    await user.click(within(dialog).getByRole('button', { name: 'Reabrir' }));
    expect(await screen.findByText('Fatura Inter reaberta.')).toBeVisible();
    expect(statement()).toMatchObject({ closed_on: null, settled_amount_cents: PROJECTED });
  });

  it('fechada, "Ajustar datas" só muda o vencimento', async () => {
    closeStatement('2026-12-29', 30000);
    const { user, section } = await renderDashboard();
    await choose(user, section, 'Ajustar datas');
    const dialog = await screen.findByRole('dialog', { name: 'Ajustar data de Inter' });
    expect(await within(dialog).findByLabelText(/Vencimento/)).toBeVisible();
    expect(within(dialog).queryByLabelText('Fechamento')).not.toBeInTheDocument();
  });

  it('sem internet, explica e não deixa salvar', async () => {
    const { user, section } = await renderDashboard();
    const dialog = await openDialog(user, section);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    fireEvent(window, new Event('offline'));
    expect(await within(dialog).findByText(/Você está sem internet/)).toBeVisible();
    expect(within(dialog).getByRole('button', { name: 'Fechar fatura' })).toBeDisabled();
    vi.restoreAllMocks();
    fireEvent(window, new Event('online'));
  });
});
