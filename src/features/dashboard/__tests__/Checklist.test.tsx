import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { QueryClient } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createQueryClient } from '@/api/query-client';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { formatMoney } from '@/lib/money';
import { db } from '@/test/db';
import { mockId } from '@/test/factories';
import { wsUrl } from '@/test/handlers';
import { cycleSummary } from '@/test/handlers/cycle-views';
import { SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

let store: SessionStore;
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
});

const INTER = mockId('statement', 1);
const CONDO = db.transactions.find((t) => t.description === 'Condomínio')!.id;

async function renderDashboard(cycleId: string = SEED.cycles.open, search = '') {
  window.history.replaceState(null, '', `/ciclos/${cycleId}${search}`);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const queryClient: QueryClient = createQueryClient();
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={queryClient} />);
  const section = await screen.findByRole('region', { name: 'Checklist' });
  await within(section).findByRole('list', { name: 'Despesas' });
  return { user, queryClient, section, ...utils };
}

/** O texto como aparece na tela (o Testing Library normaliza o espaço não separável). */
const money = (cents: number) => formatMoney(cents).replace(/\s/g, ' ');

/** Grava método e caminho das chamadas de `settle`, com o corpo. */
function spySettle() {
  const calls: { method: string; path: string; body: unknown }[] = [];
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    if (!url.pathname.endsWith('/settle')) return;
    const entry = { method: request.method, path: url.pathname, body: undefined as unknown };
    calls.push(entry);
    void request
      .clone()
      .text()
      .then((text) => (entry.body = text ? (JSON.parse(text) as unknown) : undefined));
  });
  return calls;
}

const column = (section: HTMLElement, name: 'Despesas' | 'Receitas') =>
  within(section).getByRole('list', { name });
const itemOf = (section: HTMLElement, label: string) =>
  within(section)
    .getAllByRole('listitem')
    .find((li) => within(li).queryByText(label) !== null)!;

describe('Painel: Checklist (FE-041)', () => {
  it('duas colunas, pendentes primeiro; o pendente bate com o Resumo', async () => {
    const { section, container } = await renderDashboard();
    const summary = cycleSummary(SEED_WS, SEED.cycles.open);
    const expenses = within(column(section, 'Despesas')).getAllByRole('listitem');
    expect(
      expenses.map((li) => within(li).getByText(/^(Inter|Nubank|Condomínio)$/).textContent),
    ).toEqual(['Condomínio', 'Inter', 'Nubank']);
    const incomes = within(column(section, 'Receitas')).getAllByRole('listitem');
    // Salário já recebido vai para o fim.
    expect(within(incomes.at(-1)!).getByText('Salário')).toBeVisible();
    expect(
      within(section).getByText(`Falta pagar ${money(summary.pending_expense_cents)}`),
    ).toBeVisible();
    expect(
      within(section).getByText(`Falta receber ${money(summary.pending_income_cents)}`),
    ).toBeVisible();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('marcar fatura chama statements/{id}/settle; marcar conta chama transactions/{id}/settle', async () => {
    const calls = spySettle();
    const { user, section } = await renderDashboard();
    await user.click(within(section).getByRole('checkbox', { name: 'Marcar Inter como pago' }));
    expect(await screen.findByText('Inter pago')).toBeVisible();
    await user.click(
      within(section).getByRole('checkbox', { name: 'Marcar Condomínio como pago' }),
    );
    expect(await screen.findByText('Condomínio pago')).toBeVisible();
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      `POST /v1/workspaces/${SEED_WS}/statements/${INTER}/settle`,
      `POST /v1/workspaces/${SEED_WS}/transactions/${CONDO}/settle`,
    ]);
    expect(calls[0]!.body).toBeUndefined();
    // O resumo acompanha, sem recarregar a página.
    const summary = screen.getByRole('region', { name: 'Resumo do mês' });
    const after = cycleSummary(SEED_WS, SEED.cycles.open);
    expect(await within(summary).findByText(money(after.pending_expense_cents))).toBeVisible();
    expect(within(section).getByRole('checkbox', { name: 'Marcar Inter como pago' })).toBeChecked();
  });

  it('receivable mostra o detalhe das partes, com link para o extrato', async () => {
    const { section } = await renderDashboard();
    const partner = itemOf(section, 'Parceira');
    expect(within(partner).getByRole('link', { name: 'Parceira' })).toHaveAttribute(
      'href',
      `/pessoas/${SEED.people.partner}`,
    );
    expect(
      within(partner).getByText(`${money(9600)} em partes − ${money(0)} já pagos`),
    ).toBeVisible();
  });

  it('erro 409 reverte a caixa e mostra a mensagem', async () => {
    server.use(
      http.post(wsUrl('/statements/:id/settle'), () =>
        HttpResponse.json(
          { error: { code: 'CYCLE_CLOSED', message: 'x', request_id: 'r1' } },
          { status: 409 },
        ),
      ),
    );
    const { user, section } = await renderDashboard();
    const box = within(section).getByRole('checkbox', { name: 'Marcar Inter como pago' });
    await user.click(box);
    expect(
      await screen.findByText('Este ciclo está fechado. Reabra o ciclo para editar.'),
    ).toBeVisible();
    await waitFor(() => expect(box).not.toBeChecked());
    expect(db.statements.find((s) => s.id === INTER)!.settled_at).toBeNull();
  });

  it('"Desfazer" no toast chama o DELETE …/settle', async () => {
    const calls = spySettle();
    const { user, section } = await renderDashboard();
    await user.click(within(section).getByRole('checkbox', { name: 'Marcar Inter como pago' }));
    expect(await screen.findByText('Inter pago')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Desfazer' }));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]).toMatchObject({
      method: 'DELETE',
      path: `/v1/workspaces/${SEED_WS}/statements/${INTER}/settle`,
    });
    await waitFor(() => expect(db.statements.find((s) => s.id === INTER)!.settled_at).toBeNull());
    await waitFor(() =>
      expect(
        within(section).getByRole('checkbox', { name: 'Marcar Inter como pago' }),
      ).not.toBeChecked(),
    );
  });

  it('item com vencimento passado e não pago aparece como vencido', async () => {
    db.statements.find((s) => s.id === INTER)!.due_date = '2020-01-10';
    db.statements.find((s) => s.id === mockId('statement', 2))!.due_date = '2099-01-12';
    const { section } = await renderDashboard();
    expect(within(itemOf(section, 'Inter')).getByText('venceu 10/01/2020 · vencido')).toBeVisible();
    expect(within(itemOf(section, 'Nubank')).getByText('vence 12/01/2099')).toBeVisible();
  });

  it('"Pagar outro valor" envia settled_amount_cents', async () => {
    const calls = spySettle();
    const { user, section } = await renderDashboard();
    await user.click(
      within(section).getByRole('button', { name: 'Pagar outro valor da fatura Inter' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Pagar a fatura Inter' });
    const amount = within(dialog).getByRole('textbox', { name: /Valor pago/ });
    await user.clear(amount);
    await user.type(amount, '200');
    await user.click(within(dialog).getByRole('button', { name: 'Marcar como paga' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    await waitFor(() => expect(calls[0]!.body).toEqual({ settled_amount_cents: 20000 }));
    expect(
      await within(itemOf(section, 'Inter')).findByText(`Pago: ${money(20000)}`),
    ).toBeVisible();
  });

  it('"Só pendentes" fica na URL e pede pending_only=true', async () => {
    const searches: string[] = [];
    server.events.on('request:start', ({ request }) => {
      const url = new URL(request.url);
      if (url.pathname.endsWith('/checklist')) searches.push(url.search);
    });
    const { user, section } = await renderDashboard();
    await user.click(within(section).getByRole('switch', { name: 'Só pendentes' }));
    await waitFor(() => expect(window.location.search).toBe('?pendentes=1'));
    await waitFor(() => expect(searches).toContain('?pending_only=true'));
    await waitFor(() =>
      expect(within(column(section, 'Receitas')).queryByText('Salário')).not.toBeInTheDocument(),
    );
  });

  it('ciclo fechado: caixas desabilitadas e sem "Pagar outro valor"', async () => {
    db.cycles.find((c) => c.id === SEED.cycles.open)!.status = 'closed';
    const { section } = await renderDashboard();
    for (const box of within(section).getAllByRole('checkbox')) expect(box).toBeDisabled();
    expect(within(section).queryByRole('button', { name: /Pagar outro valor/ })).toBeNull();
  });
});
