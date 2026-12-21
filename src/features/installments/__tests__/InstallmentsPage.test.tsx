import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { notifications } from '@mantine/notifications';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createQueryClient } from '@/api/query-client';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { db } from '@/test/db';
import { makePlan } from '@/test/factories';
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

const addPlan = (overrides: Parameters<typeof makePlan>[0]) =>
  db.plans.push({ ...makePlan(overrides), workspace_id: SEED_WS });

/**
 * Cenário em dez/26 (mês do ciclo atual): Geladeira 6/10 só minha, Sofá na última parcela
 * dividido 60/40 com a regra do seed, e Celular já terminado.
 */
beforeEach(() => {
  db.plans = [];
  addPlan({
    description: 'Geladeira',
    installment_amount_cents: 50000,
    installments_count: 10,
    first_reference_month: '2026-07-01',
    last_reference_month: '2027-04-01',
  });
  addPlan({
    description: 'Sofá',
    account_id: SEED.accounts.nubank,
    split_rule_id: SEED.splitRule,
    installment_amount_cents: 10000,
    installments_count: 10,
    first_reference_month: '2026-03-01',
    last_reference_month: '2026-12-01',
  });
  addPlan({
    description: 'Celular',
    installment_amount_cents: 20000,
    installments_count: 4,
    first_reference_month: '2026-01-01',
    last_reference_month: '2026-04-01',
  });
});

/** URLs dos `GET` de planos, para conferir os parâmetros. */
function spyPlanQueries() {
  const urls: URL[] = [];
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname.endsWith('/installment-plans')) urls.push(url);
  });
  return urls;
}

async function renderInstallments(path = '/prestacoes') {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={createQueryClient()} />);
  await screen.findByRole('heading', { name: 'Prestações', level: 1 });
  return { user, ...utils };
}

const table = () => screen.findByRole('table', { name: 'Prestações do mês' });
const rowOf = (name: string) =>
  screen.getAllByRole('row').find((r) => within(r).queryByRole('link', { name }) !== null)!;
const cells = (name: string) =>
  within(rowOf(name))
    .getAllByRole('cell')
    .map((c) => c.textContent?.replace(/\u00a0/g, ' '));

describe('Prestações (FE-060)', () => {
  it('mostra parcela atual, restantes e saldo vindos do servidor, e os totais do mês', async () => {
    const { container } = await renderInstallments();
    await table();
    // Descrição, local, categoria, parcela, valor, minha parte, restantes, saldo, termina, resp.
    expect(cells('Geladeira')).toEqual([
      'Geladeira',
      'Inter',
      'CO',
      '6/10',
      'R$ 500,00',
      'R$ 500,00',
      '4',
      'R$ 2.000,00',
      'abr/27',
      'Meu',
    ]);
    const totals = screen.getByRole('region', {
      name: 'Totais das prestações em andamento em dez/26',
    });
    // Por mês: 500 + 100; minha parte 500 + 60 (regra 60/40).
    expect(within(totals).getByText('R$ 600,00')).toBeVisible();
    expect(within(totals).getByText('minha parte R$ 560,00')).toBeVisible();
    expect(within(totals).getByText('R$ 2.000,00')).toBeVisible();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('`remaining: 0` mostra o selo "Última parcela"', async () => {
    await renderInstallments();
    await table();
    expect(within(rowOf('Sofá')).getByText('Última parcela')).toBeVisible();
    expect(within(rowOf('Geladeira')).queryByText('Última parcela')).toBeNull();
  });

  it('`responsibility: "shared"` mostra "Dividido", e o total por responsável usa a proporção da regra', async () => {
    await renderInstallments();
    await table();
    expect(cells('Sofá')[5]).toBe('R$ 60,00');
    expect(cells('Sofá')[9]).toBe('Dividido');
    const totals = screen.getByRole('region', { name: /Totais das prestações/ });
    expect(within(totals).getByText('R$ 100,00 (minha parte R$ 60,00)')).toBeVisible();
  });

  it('trocar o mês refaz a consulta com `month` e recalcula tudo', async () => {
    const urls = spyPlanQueries();
    await renderInstallments();
    await table();
    const month = screen.getByLabelText('Mês de referência');
    expect(month).toHaveValue('2026-12');
    fireEvent.change(month, { target: { value: '2027-01' } });
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('month')).toBe('2027-01-01'));
    await waitFor(() => expect(cells('Geladeira')[3]).toBe('7/10'));
    expect(screen.queryByRole('link', { name: 'Sofá' })).toBeNull();
    expect(window.location.search).toContain('mes=2027-01');
  });

  it('filtro "Terminado" envia `state=finished` e sobrevive na URL', async () => {
    const urls = spyPlanQueries();
    const { user } = await renderInstallments();
    await table();
    expect(urls.at(-1)?.searchParams.get('state')).toBe('active');
    await user.selectOptions(screen.getByLabelText('Situação'), 'Terminado');
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('state')).toBe('finished'));
    expect(await screen.findByRole('link', { name: 'Celular' })).toBeVisible();
    expect(cells('Celular')[3]).toBe('Terminado');
    expect(window.location.search).toContain('situacao=finished');
  });

  it('abre com os filtros da URL', async () => {
    const urls = spyPlanQueries();
    await renderInstallments(`/prestacoes?situacao=all&local=${SEED.accounts.nubank}`);
    await table();
    expect(urls[0]?.searchParams.get('state')).toBe('all');
    expect(urls[0]?.searchParams.get('account_id')).toBe(SEED.accounts.nubank);
    expect(screen.getByRole('link', { name: 'Sofá' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Geladeira' })).toBeNull();
  });

  it('ordena pelo cabeçalho; a ordem padrão é quem termina primeiro', async () => {
    const { user } = await renderInstallments('/prestacoes?situacao=all');
    await table();
    const names = () =>
      within(screen.getByRole('table'))
        .getAllByRole('link')
        .map((a) => a.textContent);
    expect(names()).toEqual(['Celular', 'Sofá', 'Geladeira']);
    await user.click(screen.getByRole('button', { name: 'Saldo devedor' }));
    expect(screen.getByRole('columnheader', { name: 'Saldo devedor' })).toHaveAttribute(
      'aria-sort',
      'ascending',
    );
    expect(names()).toEqual(['Celular', 'Sofá', 'Geladeira']);
    await user.click(screen.getByRole('button', { name: 'Saldo devedor' }));
    expect(names()).toEqual(['Geladeira', 'Celular', 'Sofá']);
  });

  it('sem prestações em andamento, convida a ver outros filtros', async () => {
    db.plans = [];
    await renderInstallments();
    expect(
      await screen.findByText('Nenhuma compra parcelada em andamento em dez/26.'),
    ).toBeVisible();
  });
});
