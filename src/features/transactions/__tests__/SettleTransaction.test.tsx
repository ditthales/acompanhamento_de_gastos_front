import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createQueryClient } from '@/api/query-client';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { db } from '@/test/db';
import { makeTransaction, mockId } from '@/test/factories';
import { wsUrl } from '@/test/handlers';
import { SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

let store: SessionStore;
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
});

async function renderList(search = '', cycleId: string = SEED.cycles.open) {
  window.history.replaceState(null, '', `/ciclos/${cycleId}/lancamentos${search}`);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={createQueryClient()} />);
  await screen.findByRole('heading', { level: 1, name: 'Lançamentos' });
  return { user, ...utils };
}

/** Grava método e caminho das chamadas a `…/transactions/:id/settle`. */
function spySettle() {
  const calls: string[] = [];
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    if (url.pathname.endsWith('/settle')) calls.push(`${request.method} ${url.pathname}`);
  });
  return calls;
}

const condominio = () => db.transactions.find((t) => t.description === 'Condomínio')!;

describe('Marcar lançamento como pago (FE-054)', () => {
  it('clique em "Pendente" chama settle e mostra "Pago"; reflete no checklist', async () => {
    const calls = spySettle();
    const { user, container } = await renderList();
    const checking = await screen.findByRole('region', { name: 'Conta corrente' });
    const badge = within(checking).getByRole('button', { name: 'Pendente: Condomínio' });
    expect(badge).toHaveAttribute('aria-pressed', 'false');
    expect(checking).toHaveTextContent('venceu 10/12');
    expect(await axe(container)).toHaveNoViolations();

    await user.click(badge);

    const paid = await within(checking).findByRole('button', { name: 'Pago: Condomínio' });
    expect(paid).toHaveAttribute('aria-pressed', 'true');
    expect(calls).toEqual([
      `POST /v1/workspaces/${SEED_WS}/transactions/${condominio().id}/settle`,
    ]);
    expect(condominio().settled_at).not.toBeNull();
    expect(await screen.findByText('Condomínio pago')).toBeInTheDocument();

    await user.click(screen.getAllByRole('link', { name: 'Painel' })[0]!);
    expect(
      await screen.findByRole('checkbox', { name: 'Marcar Condomínio como pago' }),
    ).toBeChecked();
  });

  it('receita paga mostra "Recebido" e desmarca com "Desfazer"', async () => {
    const calls = spySettle();
    const { user } = await renderList();
    const checking = await screen.findByRole('region', { name: 'Conta corrente' });
    const salary = within(checking).getByRole('button', { name: 'Recebido: Salário' });

    await user.click(salary);
    await within(checking).findByRole('button', { name: 'Pendente: Salário' });
    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));

    await within(checking).findByRole('button', { name: 'Recebido: Salário' });
    expect(calls.map((c) => c.split(' ')[0])).toEqual(['DELETE', 'POST']);
  });

  it('lançamento de cartão não tem selo; sem conta tem', async () => {
    db.transactions.push({
      ...makeTransaction({ account_id: null, description: 'Feira', amount_cents: 3000 }),
      workspace_id: SEED_WS,
    });
    await renderList();
    const inter = await screen.findByRole('region', { name: 'Inter' });
    expect(within(inter).getByText(/Jantar/)).toBeInTheDocument();
    expect(
      within(inter).queryByRole('button', { name: /^(Pendente|Pago)/ }),
    ).not.toBeInTheDocument();
    const noAccount = screen.getByRole('region', { name: 'Sem conta' });
    expect(within(noAccount).getByRole('button', { name: 'Pendente: Feira' })).toBeInTheDocument();
  });

  it('na visão "Lista", só as linhas fora de cartão têm selo', async () => {
    await renderList('?view=lista');
    const list = await screen.findByRole('list', { name: 'Lançamentos do ciclo' });
    expect(within(list).getByRole('button', { name: 'Pendente: Condomínio' })).toBeInTheDocument();
    expect(within(list).queryByRole('button', { name: /Jantar/ })).not.toBeInTheDocument();
    expect(within(list).queryByRole('button', { name: /Mercado/ })).not.toBeInTheDocument();
  });

  it('erro da API reverte o selo e avisa', async () => {
    server.use(
      http.post(wsUrl('/transactions/:id/settle'), () =>
        HttpResponse.json(
          {
            error: { code: 'CYCLE_CLOSED', message: 'Este ciclo está fechado.', request_id: 'r1' },
          },
          { status: 409 },
        ),
      ),
    );
    const { user } = await renderList();
    const checking = await screen.findByRole('region', { name: 'Conta corrente' });

    await user.click(within(checking).getByRole('button', { name: 'Pendente: Condomínio' }));

    expect(await screen.findByText(/Este ciclo está fechado/)).toBeInTheDocument();
    await waitFor(() =>
      expect(
        within(checking).getByRole('button', { name: 'Pendente: Condomínio' }),
      ).toHaveAttribute('aria-pressed', 'false'),
    );
    expect(condominio().settled_at).toBeNull();
  });

  it('ciclo fechado deixa o selo só leitura', async () => {
    db.transactions.push({
      ...makeTransaction({
        id: mockId('transaction', 90),
        cycle_id: SEED.cycles.closed,
        account_id: SEED.accounts.checking,
        description: 'Luz',
        amount_cents: 18000,
      }),
      workspace_id: SEED_WS,
    });
    await renderList('', SEED.cycles.closed);
    const checking = await screen.findByRole('region', { name: 'Conta corrente' });
    expect(within(checking).getByText('Luz')).toBeInTheDocument();
    expect(within(checking).queryByRole('button', { name: /Luz/ })).not.toBeInTheDocument();
    expect(checking).toHaveTextContent('Pendente');
  });
});
