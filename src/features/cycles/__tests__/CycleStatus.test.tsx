import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { QueryClient } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createQueryClient } from '@/api/query-client';
import { keys } from '@/api/keys';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import type { ClosedCycle, PendingItem } from '@/features/cycles/types';
import { db } from '@/test/db';
import { mockId } from '@/test/factories';
import { wsUrl } from '@/test/handlers';
import { SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

let store: SessionStore;
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
  vi.restoreAllMocks();
});

async function renderCycles() {
  window.history.replaceState(null, '', '/ciclos');
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const queryClient: QueryClient = createQueryClient();
  const user = userEvent.setup();
  render(<App sessionStore={store} queryClient={queryClient} />);
  await screen.findByRole('table', { name: 'Ciclos' });
  return { user, queryClient };
}

const row = (label: string) =>
  within(screen.getByRole('table', { name: 'Ciclos' }))
    .getAllByRole('row')
    .find((tr) => within(tr).queryByRole('link', { name: label }) !== null)!;

/** Grava as chamadas `POST` de status (`open`, `close`, `reopen`) com a query e o corpo. */
function spyStatus() {
  const calls: { action: string; search: string; body: unknown }[] = [];
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    const match = /\/cycles\/[^/]+\/(open|close|reopen)$/.exec(url.pathname);
    if (request.method !== 'POST' || !match) return;
    const entry = { action: match[1]!, search: url.search, body: undefined as unknown };
    calls.push(entry);
    void request
      .clone()
      .text()
      .then((text) => (entry.body = text ? (JSON.parse(text) as unknown) : undefined));
  });
  return calls;
}

/** `dry_run` devolve estes pendentes; o fechamento de verdade segue para o mock padrão. */
function dryRunReturns(items: PendingItem[], carryovers: ClosedCycle['carryovers'] = []) {
  server.use(
    http.post(wsUrl('/cycles/:id/close'), ({ request, params }) => {
      if (new URL(request.url).searchParams.get('dry_run') !== 'true') return undefined;
      const cycle = db.cycles.find((c) => c.id === params.id)!;
      return HttpResponse.json({
        cycle: { ...cycle, workspace_id: undefined, status: 'closed' },
        pending_items: items,
        carryovers,
      });
    }),
  );
}

const pending = (label: string, amount: number, type: 'expense' | 'income'): PendingItem => ({
  item_kind: type === 'income' ? 'transaction' : 'statement',
  item_id: mockId('statement', amount),
  label,
  type,
  due_date: '2027-01-10',
  amount_cents: amount,
  pending_cents: amount,
});

const linesOf = (list: HTMLElement) =>
  within(list)
    .getAllByRole('listitem')
    .map((li) => li.textContent.replace(/\s/g, ' '));

async function choose(user: ReturnType<typeof userEvent.setup>, label: string, action: string) {
  await user.click(within(row(label)).getByRole('button', { name: `Mais ações de ${label}` }));
  await user.click(await screen.findByRole('menuitem', { name: action }));
}

describe('Abrir, fechar e reabrir ciclo (FE-032)', () => {
  it('dry_run com 2 pendentes mostra os 2 na confirmação, e só então fecha', async () => {
    dryRunReturns([pending('Nubank', 154320, 'expense'), pending('Parceira', 48210, 'income')]);
    const calls = spyStatus();
    const { user, queryClient } = await renderCycles();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await choose(user, 'dez-26-jan-27', 'Fechar ciclo');
    const dialog = await screen.findByRole('dialog', { name: 'Fechar dez-26-jan-27?' });
    const list = await within(dialog).findByRole('list', {
      name: 'Fica pendente em dez-26-jan-27:',
    });
    // `formatMoney` usa espaço não separável entre `R$` e o número.
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent.replace(/\s/g, ' ')),
    ).toEqual([
      'Nubank R$ 1.543,20 ainda não está pago',
      'Parceira R$ 482,10 ainda não foi recebido',
    ]);
    expect(calls).toEqual([{ action: 'close', search: '?dry_run=true', body: undefined }]);
    expect(db.cycles.find((c) => c.id === SEED.cycles.open)!.status).toBe('open');
    expect(await axe(dialog)).toHaveNoViolations();

    await user.click(within(dialog).getByRole('button', { name: 'Fechar assim mesmo' }));
    expect(await screen.findByText('dez-26-jan-27 foi fechado.')).toBeVisible();
    expect(calls).toHaveLength(2);
    expect(calls[1]).toMatchObject({ action: 'close', search: '' });
    expect(db.cycles.find((c) => c.id === SEED.cycles.open)!.status).toBe('closed');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.cycles(SEED_WS) });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.workspace(SEED_WS), exact: true });
    await waitFor(() => expect(within(row('dez-26-jan-27')).getByText('Fechado')).toBeVisible());
  });

  it('mostra o que passa e o que fica, passa igual ao mostrado e o ciclo seguinte já vem novo', async () => {
    // Nubank paga em parte: faltam R$ 60,00, que passam para a fatura seguinte.
    const nubank = db.statements.find((s) => s.id === mockId('statement', 2))!;
    nubank.settled_at = '2026-12-20T12:00:00Z';
    nubank.settled_amount_cents = 45230 - 6000;
    const { user, queryClient } = await renderCycles();
    const summaryKey = keys.summary(SEED_WS, SEED.cycles.planned);
    await waitFor(() => expect(queryClient.getQueryData(summaryKey)).toBeDefined());
    expect(queryClient.getQueryData(summaryKey)).toMatchObject({ projected_balance_cents: 0 });

    await choose(user, 'dez-26-jan-27', 'Fechar ciclo');
    const dialog = await screen.findByRole('dialog', { name: 'Fechar dez-26-jan-27?' });
    const carried = await within(dialog).findByRole('list', { name: 'Passa para jan-fev-27:' });
    expect(linesOf(carried)).toEqual([
      'Você deve R$ 30,00 a Bruno',
      'Mãe R$ 23,50',
      'Parceira R$ 96,00',
      'Fatura Nubank R$ 60,00',
    ]);
    const stays = within(dialog).getByRole('list', { name: 'Fica pendente em dez-26-jan-27:' });
    expect(linesOf(stays)).toContain('Inter R$ 263,50 ainda não está pago');
    expect(linesOf(stays).join()).not.toMatch(/Nubank|Parceira/);
    expect(within(dialog).getByText('O resto passa para a próxima fatura.')).toBeVisible();
    expect(within(dialog).getByText(/^Fatura sem pagamento não passa/)).toBeVisible();
    expect(await axe(dialog)).toHaveNoViolations();

    await user.click(within(dialog).getByRole('button', { name: 'Fechar assim mesmo' }));
    expect(await screen.findByText('dez-26-jan-27 foi fechado.')).toBeVisible();
    // A mesma lista chegou ao ciclo seguinte, e a linha dele na tela já mostra o saldo novo.
    expect(db.carryovers.map((k) => [k.to_cycle_id, k.amount_cents])).toEqual(
      [-3000, 2350, 9600, 6000].map((cents) => [SEED.cycles.planned, cents]),
    );
    await waitFor(() =>
      expect(queryClient.getQueryData(summaryKey)).toMatchObject({
        pending_income_cents: 2350 + 9600,
        pending_expense_cents: 3000 + 6000,
      }),
    );
  });

  it('sem ciclo seguinte, diz que os valores entram quando ele for criado', async () => {
    db.cycles = db.cycles.filter((c) => c.id !== SEED.cycles.planned);
    const { user } = await renderCycles();
    await choose(user, 'dez-26-jan-27', 'Fechar ciclo');
    const dialog = await screen.findByRole('dialog', { name: 'Fechar dez-26-jan-27?' });
    const carried = await within(dialog).findByRole('list', {
      name: 'Passa para o próximo ciclo:',
    });
    expect(linesOf(carried)).toHaveLength(3);
    expect(
      within(dialog).getByText(
        'Ainda não há próximo ciclo. Estes valores entram quando ele for criado.',
      ),
    ).toBeVisible();
  });

  it('só com saldos passando, não fala em pendência', async () => {
    dryRunReturns(
      [],
      [
        {
          kind: 'person',
          person_id: SEED.people.partner,
          label: 'Parceira',
          amount_cents: 9600,
          to_cycle: { id: SEED.cycles.planned, label: 'jan-fev-27' },
        },
      ],
    );
    const { user } = await renderCycles();
    await choose(user, 'dez-26-jan-27', 'Fechar ciclo');
    const dialog = await screen.findByRole('dialog', { name: 'Fechar dez-26-jan-27?' });
    expect(await within(dialog).findAllByRole('list')).toHaveLength(1);
    expect(within(dialog).queryByText(/Fica pendente/)).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/fatura/i)).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Fechar ciclo' })).toBeVisible();
  });

  it('sem pendentes, a confirmação é simples', async () => {
    dryRunReturns([]);
    const { user } = await renderCycles();
    await choose(user, 'dez-26-jan-27', 'Fechar ciclo');
    const dialog = await screen.findByRole('dialog', { name: 'Fechar dez-26-jan-27?' });
    expect(await within(dialog).findByText(/O ciclo fica somente leitura/)).toBeVisible();
    expect(within(dialog).queryByRole('list')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Fechar ciclo' })).toBeVisible();
  });

  it('cancelar a confirmação não chama o close real', async () => {
    dryRunReturns([pending('Nubank', 154320, 'expense')]);
    const calls = spyStatus();
    const { user } = await renderCycles();
    await choose(user, 'dez-26-jan-27', 'Fechar ciclo');
    const dialog = await screen.findByRole('dialog', { name: 'Fechar dez-26-jan-27?' });
    await within(dialog).findByRole('list');
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(calls).toEqual([{ action: 'close', search: '?dry_run=true', body: undefined }]);
    expect(db.cycles.find((c) => c.id === SEED.cycles.open)!.status).toBe('open');
  });

  it('Tornar atual avisa que o atual será fechado e envia close_current: true', async () => {
    const calls = spyStatus();
    const { user } = await renderCycles();
    await choose(user, 'jan-fev-27', 'Tornar atual');
    const dialog = await screen.findByRole('dialog', { name: 'Tornar jan-fev-27 o ciclo atual?' });
    expect(
      await within(dialog).findByText('O ciclo atual dez-26-jan-27 será fechado.'),
    ).toBeVisible();
    // Os mesmos blocos de fechar, conferidos antes sem fechar nada.
    expect(within(dialog).getByRole('list', { name: 'Passa para jan-fev-27:' })).toBeVisible();
    expect(
      within(dialog).getByRole('list', { name: 'Fica pendente em dez-26-jan-27:' }),
    ).toBeVisible();
    expect(calls).toEqual([{ action: 'close', search: '?dry_run=true', body: undefined }]);
    await user.click(within(dialog).getByRole('button', { name: 'Tornar atual' }));
    expect(await screen.findByText('jan-fev-27 agora é o ciclo atual.')).toBeVisible();
    await waitFor(() => expect(calls[1]?.body).toEqual({ close_current: true }));
    expect(db.cycles.find((c) => c.id === SEED.cycles.planned)!.status).toBe('open');
    expect(db.cycles.find((c) => c.id === SEED.cycles.open)!.status).toBe('closed');
    await waitFor(() => expect(within(row('jan-fev-27')).getByText('Atual')).toBeVisible());
  });

  it('Reabrir pela lista volta o ciclo a aceitar edições (selo Reaberto)', async () => {
    const { user } = await renderCycles();
    await choose(user, 'nov-dez-26', 'Reabrir');
    const dialog = await screen.findByRole('dialog', { name: 'Reabrir nov-dez-26?' });
    expect(within(dialog).getByText(/volta a aceitar edições/)).toBeVisible();
    expect(
      within(dialog).getByText(
        'Os saldos que passaram dele para o ciclo seguinte voltam para ele.',
      ),
    ).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Reabrir ciclo' }));
    expect(await screen.findByText('nov-dez-26 foi reaberto.')).toBeVisible();
    await waitFor(() => expect(within(row('nov-dez-26')).getByText('Reaberto')).toBeVisible());
  });

  it('Reabrir com o saldo num ciclo já fechado mostra qual reabrir primeiro, com link', async () => {
    db.carryovers.push({
      workspace_id: SEED_WS,
      from_cycle_id: SEED.cycles.closed,
      to_cycle_id: SEED.cycles.open,
      person_id: SEED.people.partner,
      account_id: null,
      amount_cents: 58610,
    });
    db.cycles.find((c) => c.id === SEED.cycles.open)!.status = 'closed';
    const { user } = await renderCycles();
    await choose(user, 'nov-dez-26', 'Reabrir');
    const dialog = await screen.findByRole('dialog', { name: 'Reabrir nov-dez-26?' });
    await user.click(within(dialog).getByRole('button', { name: 'Reabrir ciclo' }));
    const link = await within(dialog).findByRole('link', { name: 'Reabra dez-26-jan-27 primeiro' });
    expect(within(dialog).getByRole('button', { name: 'Reabrir ciclo' })).toBeDisabled();
    expect(await axe(dialog)).toHaveNoViolations();
    await user.click(link);
    await waitFor(() => expect(window.location.pathname).toBe(`/ciclos/${SEED.cycles.open}`));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(db.cycles.find((c) => c.id === SEED.cycles.closed)!.status).toBe('closed');
  });

  it('erro da API vira aviso e o ciclo continua como estava', async () => {
    server.use(
      http.post(wsUrl('/cycles/:id/reopen'), () =>
        HttpResponse.json(
          {
            error: {
              code: 'BUSINESS_RULE',
              message: 'x',
              details: [{ issue: 'not_closed' }],
              request_id: 'r1',
            },
          },
          { status: 422 },
        ),
      ),
    );
    const { user } = await renderCycles();
    await choose(user, 'nov-dez-26', 'Reabrir');
    const dialog = await screen.findByRole('dialog', { name: 'Reabrir nov-dez-26?' });
    await user.click(within(dialog).getByRole('button', { name: 'Reabrir ciclo' }));
    expect(await screen.findByText('Este ciclo não está fechado.')).toBeVisible();
    expect(within(row('nov-dez-26')).getByText('Fechado')).toBeVisible();
  });
});
