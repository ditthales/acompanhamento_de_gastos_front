import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { leaveApp } from '@/lib/leave-app';
import { db } from '@/test/db';
import { mockId } from '@/test/factories';
import { apiUrl, errorResponse } from '@/test/handlers/shared';
import { asViewer } from '@/test/roles';
import { SEED_PASSWORD, seedAgents, seedOAuthRequest } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

vi.mock('@/lib/leave-app', () => ({ leaveApp: vi.fn() }));

const SLOW = { timeout: 4000 };
const REQUEST = mockId('oauthRequest', 1);

let store: SessionStore;
beforeEach(() => vi.mocked(leaveApp).mockClear());
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
});

function renderAuthorize(query = `?request=${REQUEST}`) {
  window.history.replaceState(null, '', `/autorizar${query}`);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  return { user, ...render(<App sessionStore={store} queryClient={createQueryClient()} />) };
}

/** As respostas que chegaram ao servidor. */
function spyConsents() {
  const bodies: unknown[] = [];
  server.events.on('request:start', ({ request }) => {
    if (request.url.endsWith('/oauth/consent')) {
      void request
        .clone()
        .json()
        .then((body: unknown) => bodies.push(body));
    }
  });
  return bodies;
}

const approve = () => screen.findByRole('button', { name: 'Autorizar' }, SLOW);
const refuse = () => screen.findByRole('button', { name: 'Recusar' }, SLOW);

describe('Autorizar um agente (FE-123)', () => {
  it('mostra quem pede, com o domínio em destaque, o que ele vê e por quanto tempo', async () => {
    seedOAuthRequest(db, {
      client_name: 'Banco Oficial',
      client_host: 'agente.exemplo.com',
      redirect_host: '127.0.0.1',
    });
    const { container } = renderAuthorize();
    await approve();
    const main = screen.getByRole('main');
    expect(within(main).getByText('agente.exemplo.com')).toBeVisible();
    expect(main).toHaveTextContent('Diz se chamar "Banco Oficial". O nome foi escolhido por ele');
    expect(main).toHaveTextContent(/Espaço\s*Minhas finanças/);
    expect(main).toHaveTextContent('Não altera nada.');
    expect(main).toHaveTextContent('ficar 30 dias sem uso');
    expect(main).toHaveTextContent('um programa neste aparelho');
    expect(main).toHaveTextContent('Você entrou como ana@exemplo.com. Usar outra conta');
    // Sem o menu do app, e nenhuma das respostas vem focada.
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(await approve()).not.toHaveFocus();
    expect(await refuse()).not.toHaveFocus();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('autorizar volta para a URL da API com o código', async () => {
    seedOAuthRequest(db);
    const bodies = spyConsents();
    const { user } = renderAuthorize();
    await user.click(await approve());
    expect(await screen.findByRole('heading', { name: 'Autorizado' })).toBeVisible();
    expect(leaveApp).toHaveBeenCalledExactlyOnceWith(
      'https://claude.ai/api/mcp/auth_callback?state=abc&code=codigo-de-exemplo',
    );
    expect(bodies).toEqual([{ request_id: REQUEST, approve: true }]);
  });

  it('recusar volta com access_denied', async () => {
    seedOAuthRequest(db);
    const bodies = spyConsents();
    const { user } = renderAuthorize();
    await user.click(await refuse());
    expect(await screen.findByRole('heading', { name: 'Recusado' })).toBeVisible();
    expect(leaveApp).toHaveBeenCalledExactlyOnceWith(
      'https://claude.ai/api/mcp/auth_callback?state=abc&error=access_denied',
    );
    expect(bodies).toEqual([{ request_id: REQUEST, approve: false }]);
  });

  it('clique duplo envia uma vez', async () => {
    seedOAuthRequest(db);
    const bodies = spyConsents();
    const { user } = renderAuthorize();
    await user.dblClick(await approve());
    await screen.findByRole('heading', { name: 'Autorizado' });
    expect(bodies).toHaveLength(1);
    expect(leaveApp).toHaveBeenCalledOnce();
  });

  it('"Usar outra conta" oferece as que já estão no aparelho e volta para o pedido', async () => {
    seedOAuthRequest(db);
    const bia = db.users.find((u) => u.display_name === 'Bia')!;
    db.auth.others = [bia.id];
    const { user } = renderAuthorize();
    await user.click(await screen.findByRole('link', { name: 'Usar outra conta' }, SLOW));
    const list = await screen.findByRole('list', { name: 'Continuar como' });
    expect(screen.getByRole('link', { name: 'Voltar para Ana' })).toHaveAttribute(
      'href',
      `/autorizar?request=${REQUEST}`,
    );
    await user.click(within(list).getByRole('link', { name: /Bia/ }));
    await waitFor(() =>
      expect(window.location.pathname + window.location.search).toBe(
        `/autorizar?request=${REQUEST}`,
      ),
    );
    expect(await screen.findByText(/Você entrou como bia@exemplo.com/)).toBeVisible();
  });

  it('sem login, passa pela entrada e volta para o pedido', async () => {
    seedOAuthRequest(db);
    db.auth.signedIn = false;
    const { user } = renderAuthorize();
    await user.type(await screen.findByLabelText(/^E-mail/, {}, SLOW), 'ana@exemplo.com');
    await user.type(screen.getByLabelText(/^Senha/), SEED_PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await approve()).toBeVisible();
    expect(window.location.pathname + window.location.search).toBe(`/autorizar?request=${REQUEST}`);
  });

  it.each([
    ['vencido', () => seedOAuthRequest(db, { expires_at: '2026-01-01T00:00:00Z' }), undefined],
    ['inexistente', () => undefined, undefined],
    ['com id inválido', () => undefined, '?request=../../me'],
    ['sem id', () => undefined, ''],
  ])('pedido %s mostra o erro e não redireciona', async (_, prepare, query) => {
    prepare();
    renderAuthorize(query);
    expect(
      await screen.findByRole('heading', { name: 'Este pedido não vale mais' }, SLOW),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Autorizar' })).not.toBeInTheDocument();
    expect(leaveApp).not.toHaveBeenCalled();
  });

  it('pedido que vence com a tela aberta também', async () => {
    seedOAuthRequest(db);
    const { user } = renderAuthorize();
    await approve();
    db.oauthRequests = [];
    await user.click(await approve());
    expect(await screen.findByRole('heading', { name: 'Este pedido não vale mais' })).toBeVisible();
    expect(leaveApp).not.toHaveBeenCalled();
  });

  it('espaço de outra pessoa: explica e só deixa recusar', async () => {
    seedOAuthRequest(db, { workspace_id: mockId('workspace', 99) });
    const { user } = renderAuthorize();
    expect(await screen.findByText(/um espaço de que você não faz parte/, {}, SLOW)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Autorizar' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Recusar e voltar ao aplicativo' }));
    await screen.findByRole('heading', { name: 'Recusado' });
    expect(leaveApp).toHaveBeenCalledWith(expect.stringContaining('error=access_denied'));
  });

  it('viewer não autoriza', async () => {
    asViewer();
    seedOAuthRequest(db);
    renderAuthorize();
    expect(
      await screen.findByText(/Seu acesso a este espaço é só de leitura/, {}, SLOW),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Autorizar' })).not.toBeInTheDocument();
  });

  it.each(['javascript:alert(document.cookie)', 'https://outro-site.com/?code=1'])(
    'não abre a volta %s',
    async (redirect_to) => {
      seedOAuthRequest(db);
      server.use(http.post(apiUrl('/v1/oauth/consent'), () => HttpResponse.json({ redirect_to })));
      const { user } = renderAuthorize();
      await user.click(await approve());
      expect(
        await screen.findByRole('heading', { name: 'O endereço de volta não é seguro' }),
      ).toBeVisible();
      expect(leaveApp).not.toHaveBeenCalled();
    },
  );

  it('com 10 acessos, explica e deixa responder de novo', async () => {
    seedOAuthRequest(db);
    seedAgents(db);
    const mine = db.agentGrants[0]!;
    db.agentGrants = Array.from({ length: 10 }, (_, i) => ({
      ...mine,
      id: mockId('agentGrant', 50 + i),
    }));
    const { user } = renderAuthorize();
    await user.click(await approve());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Você já tem 10 acessos ativos neste espaço.');
    expect(within(alert).getByRole('link')).toHaveAttribute('href', '/configuracoes/agentes');
    db.agentGrants = [];
    await user.click(await approve());
    await waitFor(() => expect(leaveApp).toHaveBeenCalledOnce());
  });

  it('quando o pedido não carrega, dá para tentar de novo', async () => {
    seedOAuthRequest(db);
    server.use(
      http.get(apiUrl('/v1/oauth/requests/:id'), () => errorResponse(429, 'RATE_LIMITED'), {
        once: true,
      }),
    );
    const { user } = renderAuthorize();
    await user.click(await screen.findByRole('button', { name: 'Tentar de novo' }, SLOW));
    expect(await approve()).toBeVisible();
  });
});
