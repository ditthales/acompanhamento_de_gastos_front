import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { db } from '@/test/db';
import { mockId } from '@/test/factories';
import { errorResponse, wsUrl } from '@/test/handlers/shared';
import { asViewer } from '@/test/roles';
import { auditEvent, seedAudit, seedCarriedDebt, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

const SLOW = { timeout: 4000 };
const PATH = '/configuracoes/historico';

let store: SessionStore;
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
});

function renderAt(path = PATH) {
  window.history.replaceState(null, '', path);
  const requests: URLSearchParams[] = [];
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    if (url.pathname.endsWith('/audit-log')) requests.push(url.searchParams);
  });
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={createQueryClient()} />);
  return { user, requests, ...utils };
}

const seedAll = () => {
  seedCarriedDebt(db);
  seedAudit(db);
};
const closing = () => screen.findByText(/^Ana fechou/, {}, SLOW);
const query = () => new URLSearchParams(window.location.search);

describe('Histórico (FE-130)', () => {
  it('chega pelas configurações: dias, valor de antes, origem e nada de id', async () => {
    seedAll();
    const { user, container } = renderAt('/configuracoes');
    await user.click(await screen.findByRole('link', { name: 'Ver o histórico' }, SLOW));
    await closing();
    const main = screen.getByRole('main');
    expect(main).toHaveTextContent(/Ana mudou Mercado: R\$\s48,90 para R\$\s452,30pelo app/);
    expect(main).toHaveTextContent('Categoria');
    expect(main).toHaveTextContent('Ana fechou nov-dez-26 (3 transferências)');
    expect(main).toHaveTextContent(/Bia criou o parcelamento Geladeira: 10x de R\$\s320,00/);
    expect(main).toHaveTextContent('pelo agente Claude');
    expect(main).toHaveTextContent(/O sistema excluiu Cinema: R\$\s64,00automático/);
    expect(screen.getByRole('heading', { name: 'Ontem', level: 2 })).toBeVisible();
    expect(main).not.toHaveTextContent(/[0-9a-f]{8}-[0-9a-f]{4}|_id|_cents/);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('os detalhes abrem e fecham', async () => {
    seedAll();
    const { user, container } = renderAt();
    // eslint-disable-next-line testing-library/no-node-access
    const event = (await closing()).closest('li')!;
    const toggle = within(event).getByRole('button', { name: 'Ver detalhes' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(event).not.toHaveTextContent('Laís');
    await user.click(toggle);
    expect(event).toHaveTextContent(
      /Passou o saldo de Laís de nov-dez-26 para dez-26-jan-27: R\$\s900,00/,
    );
    expect(event).toHaveTextContent(/Passou o resto da fatura de Inter/);
    expect(await axe(container)).toHaveNoViolations();
    await user.click(within(event).getByRole('button', { name: 'Ocultar detalhes' }));
    expect(event).not.toHaveTextContent('Laís');
  });

  it('os filtros vão para a URL e para a API; limpar traz tudo de volta', async () => {
    seedAll();
    const { user, requests } = renderAt();
    await closing();
    await user.click(screen.getByRole('combobox', { name: 'Tipo' }));
    await user.click(await screen.findByRole('option', { name: 'Orçamentos' }));
    await waitFor(() => expect(screen.queryByText(/^Ana fechou/)).not.toBeInTheDocument());
    expect(query().get('type')).toBe('orcamentos');
    expect(requests.at(-1)!.getAll('table')).toEqual(['budgets', 'budget_closures']);

    await user.click(screen.getByRole('combobox', { name: 'Quem mudou' }));
    await user.click(await screen.findByRole('option', { name: 'Bia' }));
    expect(await screen.findByText('Nada mudou com estes filtros')).toBeVisible();
    expect(query().get('user_id')).toBe(mockId('user', 2));
    await user.click(screen.getAllByRole('button', { name: 'Limpar filtros' })[0]!);
    await closing();
    expect(window.location.search).toBe('');
  });

  it('a URL já filtrada abre filtrada; período invertido não consulta', async () => {
    seedAll();
    const { requests } = renderAt(`${PATH}?source=agent&from=2026-12-20&to=2026-12-01`);
    expect(await screen.findByText('O fim vem antes do início.', {}, SLOW)).toBeVisible();
    expect(screen.getByRole('combobox', { name: 'Origem' })).toHaveValue('Agente de IA');
    expect(requests).toEqual([]);
  });

  it('sozinho no espaço, não pergunta quem mudou', async () => {
    db.auditEvents = [
      {
        ...auditEvent([
          {
            table: 'goals',
            action: 'DELETE',
            row_id: mockId('goal', 1),
            item: { name: 'Viagem' },
            before: {},
          },
        ]),
        workspace_id: SEED_WS,
      },
    ];
    renderAt();
    expect(await screen.findByText(/^Ana excluiu a reserva/, {}, SLOW)).toBeVisible();
    expect(screen.queryByRole('combobox', { name: 'Quem mudou' })).not.toBeInTheDocument();
  });

  it('do lançamento, abre o histórico dele, legível mesmo excluído', async () => {
    seedAll();
    const id = mockId('transaction', 2);
    const { user, requests } = renderAt(`/busca?q=mercado&dialog=editar&id=${id}`);
    const dialog = await screen.findByRole('dialog', { name: 'Editar lançamento' }, SLOW);
    await user.click(await within(dialog).findByRole('link', { name: 'Histórico' }, SLOW));
    expect(
      await screen.findByRole('heading', { name: 'Histórico de Mercado' }, SLOW),
    ).toBeVisible();
    expect(requests.at(-1)!.get('row_id')).toBe(id);
    expect(screen.queryByText(/^Ana fechou/)).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Tipo' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Ver o histórico inteiro' }));
    await closing();
  });

  it('carrega mais páginas', async () => {
    db.auditEvents = Array.from({ length: 31 }, (_, i) => ({
      ...auditEvent([
        {
          table: 'goals',
          action: 'DELETE',
          row_id: mockId('goal', i),
          item: { name: `Meta ${i}` },
          before: {},
        },
      ]),
      workspace_id: SEED_WS,
    }));
    const { user } = renderAt();
    await user.click(await screen.findByRole('button', { name: 'Carregar mais' }, SLOW));
    expect(await screen.findByText('Meta 30')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Carregar mais' })).not.toBeInTheDocument();
  });

  it('vazio, e erro com nova tentativa', async () => {
    server.use(
      http.get(wsUrl('/audit-log'), () => errorResponse(403, 'FORBIDDEN'), { once: true }),
    );
    const { user } = renderAt();
    expect(await screen.findByRole('alert', {}, SLOW)).toHaveTextContent(
      'Não foi possível carregar o histórico.',
    );
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('Nada mudou ainda')).toBeVisible();
  });

  it('quem não é dono não vê o menu, o link nem a tela, e nada é consultado', async () => {
    asViewer();
    seedAll();
    const { requests } = renderAt();
    expect(await screen.findByText(/^Sem permissão/, {}, SLOW)).toBeVisible();
    expect(requests).toEqual([]);
    store.stop();
    document.body.replaceChildren();
    renderAt('/configuracoes');
    expect(await screen.findByRole('heading', { name: 'Espaço' }, SLOW)).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Ver o histórico' })).not.toBeInTheDocument();
  });
});
