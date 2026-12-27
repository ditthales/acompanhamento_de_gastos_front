import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { db } from '@/test/db';
import { mockId } from '@/test/factories';
import { errorResponse, wsUrl } from '@/test/handlers/shared';
import { asViewer } from '@/test/roles';
import { SEED_WS, seedAgents } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

const SLOW = { timeout: 4000 };

let store: SessionStore;
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
  vi.restoreAllMocks();
});

function renderAgents(path = '/configuracoes/agentes') {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const queryClient = createQueryClient();
  // O `userEvent` põe uma área de transferência de mentira no navegador.
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={queryClient} />);
  return { user, queryClient, ...utils };
}

const createButton = () => screen.findByRole('button', { name: 'Criar token' }, SLOW);

async function createToken(user: ReturnType<typeof userEvent.setup>, name = 'Meu agente') {
  await user.click(await createButton());
  const dialog = await screen.findByRole('dialog', { name: 'Criar token' });
  await user.type(within(dialog).getByRole('textbox', { name: /Nome/ }), name);
  await user.click(within(dialog).getByRole('button', { name: 'Criar token' }));
  const reveal = await screen.findByRole('dialog', { name: 'Token criado' }, SLOW);
  const field = within(reveal).getByRole<HTMLInputElement>('textbox', { name: 'Token' });
  return { reveal, token: field.value, field };
}

describe('Agentes de IA (FE-122)', () => {
  it('chega pelas configurações e mostra quem tem acesso', async () => {
    seedAgents(db);
    const { user, container } = renderAgents('/configuracoes');
    await user.click(await screen.findByRole('link', { name: 'Ver agentes conectados' }, SLOW));
    expect(await screen.findByRole('heading', { name: 'Agentes de IA' }, SLOW)).toBeVisible();
    const list = await screen.findByRole('list', { name: 'Com acesso' });
    expect(list).toHaveTextContent(/Claude Code do notebook.*Nunca usado.*Vence em 5 dias.*Token/);
    expect(list).toHaveTextContent(/Usado hoje.*se não for usado.*Login do aplicativo/);
    // O dono vê os dos outros, com o nome; os dele não têm nome.
    expect(within(list).getAllByText(/^De /)).toHaveLength(1);
    expect(within(list).getByText('De Bia')).toBeVisible();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('o endereço já tem o id do espaço e dá para copiar', async () => {
    const { user } = renderAgents();
    const address = await screen.findByRole('textbox', { name: 'Endereço deste espaço' }, SLOW);
    expect((address as HTMLInputElement).value).toMatch(
      new RegExp(`^https?://.+/mcp/workspaces/${SEED_WS}$`),
    );
    await user.click(screen.getByRole('button', { name: 'Copiar Endereço deste espaço' }));
    expect(await navigator.clipboard.readText()).toBe((address as HTMLInputElement).value);
    await waitFor(() =>
      expect(screen.getAllByRole('status').map((s) => s.textContent)).toContain('Copiado'),
    );
  });

  it('cria com nome e validade, copia e fecha sem perguntar', async () => {
    const bodies: unknown[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.method === 'POST' && request.url.endsWith('/agent-grants')) {
        void request
          .clone()
          .json()
          .then((body: unknown) => bodies.push(body));
      }
    });
    const { user } = renderAgents();
    expect(await screen.findByText(/Nenhum agente tem acesso/, {}, SLOW)).toBeVisible();
    await user.click(await createButton());
    const dialog = await screen.findByRole('dialog', { name: 'Criar token' });
    await user.click(within(dialog).getByRole('button', { name: 'Criar token' }));
    expect(await within(dialog).findByText('Informe um nome de até 60 caracteres.')).toBeVisible();
    await user.type(within(dialog).getByRole('textbox', { name: /Nome/ }), '  Meu agente ');
    await user.click(within(dialog).getByRole('radio', { name: '1 ano' }));
    await user.click(within(dialog).getByRole('button', { name: 'Criar token' }));

    const reveal = await screen.findByRole('dialog', { name: 'Token criado' }, SLOW);
    expect(bodies).toEqual([{ name: 'Meu agente', expires_in_days: 365 }]);
    await user.click(within(reveal).getByRole('button', { name: 'Copiar Token' }));
    expect(await navigator.clipboard.readText()).toMatch(/^agt_/);
    await user.click(within(reveal).getAllByRole('button', { name: 'Fechar' }).at(-1)!);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByRole('heading', { name: 'Meu agente' })).toBeVisible();
  });

  it('fechar sem copiar pede confirmação', async () => {
    const { user } = renderAgents();
    const { token } = await createToken(user);
    await user.keyboard('{Escape}');
    const ask = await screen.findByRole('dialog', { name: 'Fechar sem copiar?' });
    await user.click(within(ask).getByRole('button', { name: 'Voltar' }));
    await waitFor(() => expect(ask).not.toBeInTheDocument());
    expect(screen.getByDisplayValue(token)).toBeVisible();

    await user.keyboard('{Escape}');
    await user.click(await screen.findByRole('button', { name: 'Fechar sem copiar' }));
    await waitFor(() => expect(screen.queryByDisplayValue(token)).not.toBeInTheDocument());
  });

  it('o token não fica no cache, no armazenamento nem na URL, e some ao sair da tela', async () => {
    const { user, queryClient } = renderAgents();
    const { reveal, token } = await createToken(user);
    const everywhere = () =>
      JSON.stringify([
        queryClient
          .getQueryCache()
          .getAll()
          .map((q) => q.state.data),
        Object.entries(localStorage),
        Object.entries(sessionStorage),
        window.location.href,
      ]);
    expect(everywhere()).not.toContain(token);

    // Voltar do navegador com o diálogo aberto, sem fechar nada.
    window.history.pushState(null, '', '/configuracoes');
    fireEvent.popState(window);
    await waitFor(() => expect(reveal).not.toBeInTheDocument(), SLOW);
    expect(screen.queryByDisplayValue(token)).not.toBeInTheDocument();
    await waitFor(() =>
      expect(
        JSON.stringify(
          queryClient
            .getMutationCache()
            .getAll()
            .map((m) => m.state.data),
        ),
      ).not.toContain(token),
    );
    expect(everywhere()).not.toContain(token);
  });

  it('sem permissão para copiar, seleciona o texto; copiar à mão também conta', async () => {
    const { user } = renderAgents();
    const { reveal, token, field } = await createToken(user);
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new DOMException('não'));
    await user.click(within(reveal).getByRole('button', { name: 'Copiar Token' }));
    expect(await within(reveal).findByText(/O navegador não deixou copiar/)).toBeVisible();
    expect(field).toHaveFocus();
    expect(field.selectionEnd! - field.selectionStart!).toBe(token.length);

    fireEvent.copy(field);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('com 10 acessos ativos, explica o limite', async () => {
    seedAgents(db);
    const mine = db.agentGrants[0]!;
    db.agentGrants = Array.from({ length: 10 }, (_, i) => ({
      ...mine,
      id: mockId('agentGrant', 50 + i),
    }));
    const { user } = renderAgents();
    await user.click(await createButton());
    const dialog = await screen.findByRole('dialog', { name: 'Criar token' });
    await user.type(within(dialog).getByRole('textbox', { name: /Nome/ }), 'Mais um');
    await user.click(within(dialog).getByRole('button', { name: 'Criar token' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Você já tem 10 acessos ativos neste espaço. Revogue um para criar outro.',
    );
  });

  it('revogar confirma e tira da lista', async () => {
    seedAgents(db);
    const { user } = renderAgents();
    await user.click(await screen.findByRole('button', { name: 'Revogar Claude' }, SLOW));
    const ask = await screen.findByRole('dialog', { name: 'Revogar Claude?' });
    expect(ask).toHaveTextContent('para de ler este espaço já na próxima consulta');
    await user.click(within(ask).getByRole('button', { name: 'Revogar' }));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Revogar Claude' })).not.toBeInTheDocument(),
    );
    expect(db.agentGrants).toHaveLength(2);
    expect(await screen.findByText('Acesso de Claude revogado.')).toBeVisible();
  });

  it('já revogado em outro lugar também sai da lista; outro erro o mantém', async () => {
    seedAgents(db);
    const { user } = renderAgents();
    const revoke = async () => {
      await user.click(await screen.findByRole('button', { name: 'Revogar Claude' }, SLOW));
      const ask = await screen.findByRole('dialog', { name: 'Revogar Claude?' });
      await user.click(within(ask).getByRole('button', { name: 'Revogar' }));
    };
    server.use(
      http.delete(wsUrl('/agent-grants/:id'), () => errorResponse(403, 'FORBIDDEN'), {
        once: true,
      }),
    );
    await revoke();
    expect(await screen.findByText(/permissão/)).toBeVisible();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Revogar Claude' })).toBeVisible();

    db.agentGrants = db.agentGrants.filter((g) => g.name !== 'Claude');
    await revoke();
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Revogar Claude' })).not.toBeInTheDocument(),
    );
  });

  it('viewer não cria nem consulta a lista', async () => {
    asViewer();
    const calls: string[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.url.includes('agent-grants')) calls.push(request.url);
    });
    renderAgents();
    expect(
      await screen.findByText(/Seu acesso a este espaço é só de leitura/, {}, SLOW),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Criar token' })).not.toBeInTheDocument();
    expect(calls).toEqual([]);
  });

  it('quando a lista falha, dá para tentar de novo', async () => {
    seedAgents(db);
    server.use(
      http.get(wsUrl('/agent-grants'), () => errorResponse(400, 'VALIDATION_ERROR'), {
        once: true,
      }),
    );
    const { user } = renderAgents();
    expect(await screen.findByRole('alert', {}, SLOW)).toHaveTextContent(
      'Não foi possível carregar os agentes.',
    );
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByRole('list', { name: 'Com acesso' })).toBeVisible();
  });
});
