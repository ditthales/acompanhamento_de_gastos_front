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

/** Grava as URLs de `GET …/installments/projection`. */
function spyProjection() {
  const urls: URL[] = [];
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    if (url.pathname.endsWith('/installments/projection')) urls.push(url);
  });
  return urls;
}

const table = () => screen.findByRole('table', { name: 'Projeção mês a mês' });

/** Linhas de dados da tabela (sem o cabeçalho). */
const dataRows = async () =>
  within(await table())
    .getAllByRole('row')
    .slice(1);

const rowOf = async (month: string) =>
  (await dataRows()).find((r) => within(r).queryByText(month, { selector: 'span' }))!;

const nbsp = (s: string | null | undefined) => s?.replace(/\u00a0/g, ' ');

/** Sofá (450,00 até dez/26) passa a ser dividido 60/40 com a regra do cenário. */
function shareSofa() {
  db.plans.find((p) => p.id === mockId('plan', 2))!.split_rule_id = SEED.splitRule;
}

describe('Projeção de término (FE-063)', () => {
  it('um mês por item da resposta, em sequência e sem repetir, com o destaque do alívio', async () => {
    const urls = spyProjection();
    renderAt('/prestacoes/projecao');
    const rows = await dataRows();
    expect(rows).toHaveLength(24);
    const months = rows.map((r) => within(r).getAllByRole('cell')[0]!.textContent);
    expect(new Set(months).size).toBe(24);
    expect(months.slice(0, 3)).toEqual(['dez/26', 'jan/27', 'fev/27']);
    expect(months.at(-1)).toBe('nov/28');
    expect(urls[0]!.searchParams.get('months')).toBe('24');
    expect(
      await screen.findByRole('img', {
        name: /Barras de quanto se paga de parcelas por mês, de dez\/26 a nov\/28/,
      }),
    ).toBeInTheDocument();

    // O Sofá termina em dez/26: a parcela mensal cai em jan/27.
    expect(nbsp(screen.getByText(/^Em jan\/27 a parcela mensal cai/).textContent)).toBe(
      'Em jan/27 a parcela mensal cai R$ 450,00',
    );
    expect(nbsp(within(await rowOf('dez/26')).getAllByRole('cell')[1]!.textContent)).toBe(
      'R$ 730,63',
    );
    expect(nbsp(within(await rowOf('jan/27')).getAllByRole('cell')[1]!.textContent)).toBe(
      'R$ 280,63',
    );
    expect(await axe(screen.getByRole('main'))).toHaveNoViolations();
  });

  it('"Só meu" troca a série para `my_cents`, com a parte real da divisão', async () => {
    shareSofa();
    const { user } = renderAt('/prestacoes/projecao');
    await table();
    await user.click(screen.getByRole('radio', { name: 'Só meu' }));
    await waitFor(() => expect(window.location.search).toBe('?share=mine'));
    // Dezembro: Notebook inteiro (280,63) + 60% do Sofá (270,00).
    expect(nbsp(within(await rowOf('dez/26')).getAllByRole('cell')[1]!.textContent)).toBe(
      'R$ 550,63',
    );
    expect(nbsp(screen.getByText(/^Em jan\/27 sua parcela mensal cai/).textContent)).toBe(
      'Em jan/27 sua parcela mensal cai R$ 270,00',
    );
  });

  it('mês com `ending_count: 2` lista os 2 planos ao clicar', async () => {
    db.plans.push({
      ...makePlan({
        id: mockId('plan', 9),
        description: 'Geladeira',
        installment_amount_cents: 20000,
        installments_count: 6,
        first_reference_month: '2027-01-01',
        last_reference_month: '2027-06-01',
        total_amount_cents: 120000,
      }),
      workspace_id: SEED_WS,
    });
    const { user } = renderAt('/prestacoes/projecao');
    const row = await rowOf('jun/27');
    await user.click(
      within(row).getByRole('button', { name: /Ver os planos que terminam em jun\/27/ }),
    );
    const panel = await screen.findByRole('region', { name: 'Terminam em jun/27' });
    await waitFor(() => expect(within(panel).getAllByRole('listitem')).toHaveLength(2));
    expect(within(panel).getByRole('link', { name: 'Notebook' })).toHaveAttribute(
      'href',
      `/prestacoes/${mockId('plan', 1)}`,
    );
    expect(within(panel).getByRole('link', { name: 'Geladeira' })).toBeVisible();
    expect(nbsp(within(row).getAllByRole('cell')[2]!.textContent)).toBe('R$ 480,63 (2 planos)');
  });

  it('mudar "quantos meses" refaz a consulta com `months`', async () => {
    const urls = spyProjection();
    const { user } = renderAt('/prestacoes/projecao');
    await table();
    await user.click(screen.getByRole('radio', { name: '12 meses' }));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get('months')).toBe('12'));
    await waitFor(async () => expect(await dataRows()).toHaveLength(12));
    expect(window.location.search).toBe('?months=12');
  });

  it('sem prestações no período, o estado vazio', async () => {
    db.plans = [];
    renderAt('/prestacoes/projecao');
    expect(
      await screen.findByRole('heading', { name: 'Nenhuma prestação pela frente' }),
    ).toBeVisible();
  });
});
