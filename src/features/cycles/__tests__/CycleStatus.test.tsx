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
      name: 'Ainda há itens pendentes neste ciclo:',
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

  it('o que eu devo a alguém aparece entre as despesas, e o que me devem entre as receitas (FE-080)', async () => {
    const { user } = await renderCycles();
    await choose(user, 'dez-26-jan-27', 'Fechar ciclo');
    const dialog = await screen.findByRole('dialog', { name: 'Fechar dez-26-jan-27?' });
    const list = await within(dialog).findByRole('list');
    const lines = within(list)
      .getAllByRole('listitem')
      .map((li) => li.textContent.replace(/\s/g, ' '));
    expect(lines.slice(0, 2)).toEqual([
      'Mãe R$ 23,50 ainda não foi recebido',
      'Parceira R$ 96,00 ainda não foi recebido',
    ]);
    expect(lines).toContain('Pagar a Bruno R$ 30,00');
    expect(lines.indexOf('Pagar a Bruno R$ 30,00')).toBeGreaterThan(1);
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
    await user.click(within(dialog).getByRole('button', { name: 'Tornar atual' }));
    expect(await screen.findByText('jan-fev-27 agora é o ciclo atual.')).toBeVisible();
    await waitFor(() => expect(calls[0]?.body).toEqual({ close_current: true }));
    expect(db.cycles.find((c) => c.id === SEED.cycles.planned)!.status).toBe('open');
    expect(db.cycles.find((c) => c.id === SEED.cycles.open)!.status).toBe('closed');
    await waitFor(() => expect(within(row('jan-fev-27')).getByText('Atual')).toBeVisible());
  });

  it('Reabrir pela lista volta o ciclo a aceitar edições (selo Reaberto)', async () => {
    const { user } = await renderCycles();
    await choose(user, 'nov-dez-26', 'Reabrir');
    const dialog = await screen.findByRole('dialog', { name: 'Reabrir nov-dez-26?' });
    expect(within(dialog).getByText(/volta a aceitar edições/)).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Reabrir ciclo' }));
    expect(await screen.findByText('nov-dez-26 foi reaberto.')).toBeVisible();
    await waitFor(() => expect(within(row('nov-dez-26')).getByText('Reaberto')).toBeVisible());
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
