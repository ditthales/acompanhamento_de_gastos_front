import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { QueryClient } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createQueryClient } from '@/api/query-client';
import { invalidateCycle } from '@/api/keys';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import type { CycleSummary } from '@/features/cycles/types';
import { formatMoney } from '@/lib/money';
import { db } from '@/test/db';
import { wsUrl } from '@/test/handlers';
import { cycleSummary } from '@/test/handlers/cycle-views';
import { SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

let store: SessionStore;
afterEach(() => store.stop());

async function renderDashboard(cycleId: string = SEED.cycles.open) {
  window.history.replaceState(null, '', `/ciclos/${cycleId}`);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const queryClient: QueryClient = createQueryClient();
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={queryClient} />);
  const section = await screen.findByRole('region', { name: 'Resumo do mês' });
  await within(section).findByText('A receber');
  return { user, queryClient, section, ...utils };
}

/** O texto como aparece na tela (o Testing Library normaliza o espaço não separável). */
const money = (cents: number) => formatMoney(cents).replace(/\s/g, ' ');

function summaryReturns(body: Partial<CycleSummary>) {
  server.use(
    http.get(wsUrl('/cycles/:id/summary'), ({ params }) =>
      HttpResponse.json({ ...cycleSummary(SEED_WS, String(params.id)), ...body }),
    ),
  );
}

describe('Painel: Resumo (FE-040)', () => {
  it('renderiza os três valores formatados, os totais e o progresso', async () => {
    summaryReturns({
      pending_income_cents: 1250000,
      pending_expense_cents: 980000,
      projected_balance_cents: 270000,
      total_income_cents: 1400000,
      total_expense_cents: 1210000,
      pending_count: 9,
      items_count: 17,
    });
    const { section, container } = await renderDashboard();
    expect(screen.getByRole('heading', { name: 'dez-26-jan-27', level: 1 })).toBeVisible();
    expect(screen.getByText('05/12/2026 – 04/01/2027')).toBeVisible();
    expect(within(section).getByText(money(1250000))).toBeVisible();
    expect(within(section).getByText(money(980000))).toBeVisible();
    expect(within(section).getByText(money(270000))).toBeVisible();
    expect(
      within(section).getByText(
        `Total do ciclo: receitas ${money(1400000)} · despesas ${money(1210000)}`,
      ),
    ).toBeVisible();
    expect(within(section).getByText('8 de 17 itens pagos')).toBeVisible();
    const bar = within(section).getByRole('progressbar', { name: 'Itens pagos' });
    expect(bar).toHaveAttribute('value', '8');
    expect(bar).toHaveAttribute('max', '17');
    expect(within(section).queryByText(/Saldo projetado negativo/)).not.toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('o que passa do combinado aparece à parte, junto do reservado nos orçamentos (FE-146)', async () => {
    summaryReturns({ deferred_income_cents: 200000, budget_reserved_cents: 8000 });
    const { section, container } = await renderDashboard();
    const note = within(section).getByText(
      `${money(200000)} ficam para o próximo ciclo, pelo que foi combinado.`,
    );
    const reserved = within(section).getByText(
      `A pagar inclui ${money(8000)} reservados nos orçamentos.`,
    );
    expect(note).toBeVisible();
    expect(note.compareDocumentPosition(reserved)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('saldo negativo aparece com sinal e o rótulo de alerta para leitor de tela', async () => {
    const { section } = await renderDashboard();
    const balance = cycleSummary(SEED_WS, SEED.cycles.open).projected_balance_cents;
    expect(balance).toBeLessThan(0);
    expect(within(section).getByText(money(balance))).toBeVisible();
    expect(
      within(section).getByText(`Saldo projetado negativo: ${money(balance)}`),
    ).toBeInTheDocument();
  });

  it('atualiza sozinho quando o ciclo é invalidado (como depois de marcar um item)', async () => {
    const { section, queryClient } = await renderDashboard();
    const before = cycleSummary(SEED_WS, SEED.cycles.open);
    // Paga a conta de condomínio, como o checklist (FE-041) fará.
    db.transactions.find((t) => t.description === 'Condomínio')!.settled_at =
      '2026-12-10T12:00:00Z';
    const after = cycleSummary(SEED_WS, SEED.cycles.open);
    expect(after.pending_expense_cents).toBe(before.pending_expense_cents - 65000);
    await act(() => invalidateCycle(queryClient, SEED_WS, SEED.cycles.open));
    expect(await within(section).findByText(money(after.pending_expense_cents))).toBeVisible();
    expect(
      within(section).getByText(
        `${after.items_count - after.pending_count} de ${after.items_count} itens pagos`,
      ),
    ).toBeVisible();
  });

  it('ciclo sem itens: zeros e "Nada lançado neste ciclo ainda."', async () => {
    await renderDashboard(SEED.cycles.planned);
    const section = screen.getByRole('region', { name: 'Resumo do mês' });
    expect(await within(section).findByText('Nada lançado neste ciclo ainda.')).toBeVisible();
    expect(within(section).queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('erro ao carregar mostra a mensagem e "Tentar de novo"', async () => {
    server.use(
      http.get(wsUrl('/cycles/:id/summary'), () =>
        HttpResponse.json(
          { error: { code: 'FORBIDDEN', message: 'x', request_id: 'r1' } },
          { status: 403 },
        ),
      ),
    );
    window.history.replaceState(null, '', `/ciclos/${SEED.cycles.open}`);
    const hub = createChannelHub();
    store = createSessionStore({ createChannel: () => hub.channel() });
    render(<App sessionStore={store} queryClient={createQueryClient()} />);
    expect(await screen.findByText(/Não foi possível carregar o resumo/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
  });
});
