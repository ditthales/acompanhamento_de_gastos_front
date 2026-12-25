import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { notifications } from '@mantine/notifications';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
  vi.restoreAllMocks();
  notifications.clean();
  notifications.cleanQueue();
});

function renderAt(path: string) {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={createQueryClient()} />);
  return { user, ...utils };
}

function spyByAccount() {
  const urls: URL[] = [];
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    if (url.pathname.endsWith('/installments/by-account')) urls.push(url);
  });
  return urls;
}

const table = () => screen.findByRole('table', { name: 'Saldo devedor por credor' });
const nbsp = (s: string | null | undefined) => s?.replace(/\u00a0/g, ' ');
const cells = (row: HTMLElement) =>
  within(row)
    .getAllByRole('cell')
    .map((c) => nbsp(c.textContent));

/** Mais um plano no Inter, dividido 60/40: 3× de 100,00 de nov/26 a jan/27 (2/3 em dez). */
function addSharedPlan() {
  db.plans.push({
    ...makePlan({
      id: mockId('plan', 9),
      description: 'Passagem',
      split_rule_id: SEED.splitRule,
      installment_amount_cents: 10000,
      installments_count: 3,
      first_reference_month: '2026-11-01',
      last_reference_month: '2027-01-01',
      total_amount_cents: 30000,
    }),
    workspace_id: SEED_WS,
  });
}

describe('Saldo por credor (FE-064)', () => {
  it('linhas por local e rodapé com as somas; o "pra quitar" bate com o saldo de Prestações', async () => {
    addSharedPlan();
    renderAt('/prestacoes/credores');
    const rows = within(await table()).getAllByRole('row');
    // Cabeçalho, Inter, Nubank e o rodapé.
    expect(rows).toHaveLength(4);
    expect(cells(rows[1]!)).toEqual([
      'Inter',
      'Cartão de crédito',
      '2',
      'R$ 380,63',
      'R$ 1.783,78',
      'R$ 1.743,78',
    ]);
    expect(cells(rows[2]!)).toEqual([
      'Nubank',
      'Cartão de crédito',
      '1',
      'R$ 450,00',
      'R$ 0,00',
      'R$ 0,00',
    ]);
    const footer = nbsp(rows[3]!.textContent);
    expect(footer).toContain('R$ 830,63');
    expect(footer).toContain('R$ 1.783,78');
    expect(footer).toContain('R$ 1.743,78');
    expect(await axe(screen.getByRole('main'))).toHaveNoViolations();
  });

  it('a soma do "pra quitar" é o saldo devedor total de Prestações no mesmo mês', async () => {
    addSharedPlan();
    renderAt('/prestacoes');
    const totals = await screen.findByRole('region', { name: /Totais das prestações/ });
    expect(nbsp(totals.textContent)).toContain('R$ 1.783,78');
  });

  it('o filtro "terminam em até" envia `max_remaining`', async () => {
    const urls = spyByAccount();
    const { user } = renderAt('/prestacoes/credores');
    await table();
    expect(urls[0]!.searchParams.has('max_remaining')).toBe(false);
    await user.selectOptions(screen.getByLabelText('Terminam em até'), '1 parcela');
    await waitFor(() => expect(urls.at(-1)!.searchParams.get('max_remaining')).toBe('1'));
    expect(window.location.search).toBe('?max_remaining=1');
    // Só o Sofá (última parcela em dez/26) termina em até 1 parcela.
    await waitFor(() =>
      expect(within(screen.getByRole('table')).queryByRole('link', { name: /Inter/ })).toBeNull(),
    );
    expect(within(screen.getByRole('table')).getByRole('link', { name: /Nubank/ })).toBeVisible();
  });

  it('clicar no local abre Prestações filtrado por ele', async () => {
    const { user } = renderAt('/prestacoes/credores');
    await table();
    await user.click(screen.getByRole('link', { name: 'Ver as prestações de Inter' }));
    await waitFor(() => expect(window.location.pathname).toBe('/prestacoes'));
    const query = new URLSearchParams(window.location.search);
    expect(query.get('local')).toBe(SEED.accounts.inter);
    expect(query.get('mes')).toBe('2026-12');
    const list = await screen.findByRole('table', { name: 'Prestações do mês' });
    expect(within(list).getByRole('link', { name: 'Notebook' })).toBeVisible();
    expect(within(list).queryByRole('link', { name: 'Sofá' })).toBeNull();
  });
});
