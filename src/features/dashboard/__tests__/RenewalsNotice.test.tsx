import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { notifications } from '@mantine/notifications';
import { afterEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { addDays, formatDate, todayIn } from '@/lib/dates';
import { db } from '@/test/db';
import { makeRecurring, makeTransaction, mockId } from '@/test/factories';
import { SEED, SEED_WS } from '@/test/seed';
import { createChannelHub } from '@/test/session';

let store: SessionStore;
afterEach(() => {
  store.stop();
  notifications.clean();
  notifications.cleanQueue();
});

const { open, closed } = SEED.cycles;
const DOMAIN = mockId('recurring', 80);
const inDays = (days: number) => addDays(todayIn('America/Sao_Paulo'), days);

/** Assinatura anual que renova daqui a `days` dias. */
function addYearly(days: number, overrides: Parameters<typeof makeRecurring>[0] = {}) {
  const on = inDays(days);
  db.recurring.push({
    ...makeRecurring({
      id: DOMAIN,
      description: 'Domínio',
      amount_cents: 12000,
      day_of_month: null,
      interval_unit: 'year',
      interval_count: 1,
      anchor_on: on,
      starts_on_month: `${on.slice(0, 7)}-01`,
      ...overrides,
    }),
    workspace_id: SEED_WS,
  });
}

async function renderAt(path: string, heading: string) {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={createQueryClient()} />);
  await screen.findByRole('heading', { name: heading });
  return { user, ...utils };
}
const renderDashboard = (cycle: string = open) => renderAt(`/ciclos/${cycle}`, 'Checklist');

const LIST = { name: 'Renovações próximas' };
const text = (el: HTMLElement) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('Painel: renovações próximas (FE-189)', () => {
  it('mostra nome, prazo, data, intervalo e valor, e leva ao cadastro', async () => {
    addYearly(30);
    addYearly(1, {
      id: mockId('recurring', 81),
      description: 'Seguro',
      interval_unit: 'month',
      interval_count: 3,
    });
    const { container } = await renderDashboard();
    const links = within(await screen.findByRole('list', LIST)).getAllByRole('link');
    expect(links.map(text)).toEqual([
      `Seguro Renova amanhã ${formatDate(inDays(1))} A cada 3 meses R$ 120,00`,
      `Domínio Renova em 30 dias ${formatDate(inDays(30))} Todo ano R$ 120,00`,
    ]);
    expect(links[1]).toHaveAttribute('href', `/cadastros/recorrentes?editar=${DOMAIN}`);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('longe de renovar, nada aparece', async () => {
    addYearly(31);
    await renderDashboard();
    await screen.findByRole('region', { name: 'Contas por pessoa' });
    expect(screen.queryByRole('list', LIST)).toBeNull();
  });

  it('ciclo fechado não mostra', async () => {
    addYearly(0);
    await renderDashboard(closed);
    await screen.findByRole('region', { name: 'Contas por pessoa' });
    expect(screen.queryByRole('list', LIST)).toBeNull();
  });

  it('pagar pelo checklist tira do aviso', async () => {
    addYearly(0);
    db.transactions.push({
      ...makeTransaction({
        cycle_id: open,
        account_id: SEED.accounts.checking,
        recurring_template_id: DOMAIN,
        description: 'Domínio',
        amount_cents: 12000,
        occurred_on: inDays(0),
        due_date: inDays(0),
        settled_at: null,
        is_settled: false,
      }),
      workspace_id: SEED_WS,
    });
    const { user } = await renderDashboard();
    expect(text(await screen.findByRole('list', LIST))).toContain('Renova hoje');
    await user.click(await screen.findByRole('checkbox', { name: 'Marcar Domínio como pago' }));
    await waitFor(() => expect(screen.queryByRole('list', LIST)).toBeNull());
  });

  it('a lista de recorrentes leva a etiqueta, que some ao arquivar', async () => {
    addYearly(12);
    const { user } = await renderAt('/cadastros/recorrentes', 'Itens recorrentes');
    expect(await screen.findByText('Renova em 12 dias')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Arquivar Domínio' }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Arquivar' }),
    );
    await waitFor(() => expect(screen.queryByText('Renova em 12 dias')).toBeNull());
  });
});
