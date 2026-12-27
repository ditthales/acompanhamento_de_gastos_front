import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { focusManager } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { ApiError, errorMessage } from '@/api/errors';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { db } from '@/test/db';
import { mockId } from '@/test/factories';
import { wsUrl } from '@/test/handlers';
import { SEED, seedOAuthRequest } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

const LOCKED = 'Nome, senha e acesso de agentes não mudam na conta de demonstração.';
const REBUILT = 'Os dados da demonstração foram refeitos.';
const GONE = mockId('cycle', 99);

let store: SessionStore;
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
  focusManager.setFocused(undefined);
  localStorage.clear();
});

const asDemo = () => {
  db.users.find((u) => u.id === SEED.user)!.is_demo = true;
};

function renderAt(path: string) {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const requests: string[] = [];
  server.events.on('request:start', ({ request }) => {
    requests.push(`${request.method} ${new URL(request.url).pathname}`);
  });
  return {
    user: userEvent.setup(),
    requests,
    ...render(
      <StrictMode>
        <App sessionStore={store} queryClient={createQueryClient()} />
      </StrictMode>,
    ),
  };
}

const banner = () => screen.findByRole('region', { name: 'Conta de demonstração' });
const settings = () => screen.findByRole('heading', { name: 'Configurações', level: 1 });
const sections = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);

const now = Date.now;
/** Volta para a aba, com os dados já velhos. */
const comeBack = (ms: number) =>
  act(() => {
    vi.spyOn(Date, 'now').mockImplementation(() => now() + ms);
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });

describe('Aviso da conta de demonstração (FE-148)', () => {
  it('aparece em todas as telas do menu, sem botão de dispensar nem anúncio repetido', async () => {
    asDemo();
    const { container } = renderAt('/pessoas');
    const notice = await banner();
    expect(notice).toHaveTextContent(
      'Conta de demonstração. Os dados são fictícios. Mexa à vontade: tudo volta ao original todo dia às 5h. Não escreva dados reais.',
    );
    expect(within(notice).queryByRole('button')).not.toBeInTheDocument();
    expect(notice).not.toHaveAttribute('role', 'status');
    expect(notice).not.toHaveAttribute('aria-live');
    expect(await axe(container)).toHaveNoViolations();
  });

  it('no celular, a versão curta abre o texto completo ao tocar', async () => {
    asDemo();
    const { user } = renderAt('/pessoas');
    const short = within(await banner()).getByText('Demonstração: dados fictícios');
    // eslint-disable-next-line testing-library/no-node-access
    const details = short.closest('details')!;
    expect(details).not.toHaveAttribute('open');
    await user.click(short);
    expect(details).toHaveAttribute('open');
  });

  it('a conta comum não vê o aviso', async () => {
    renderAt('/configuracoes');
    await settings();
    expect(screen.queryByRole('region', { name: 'Conta de demonstração' })).not.toBeInTheDocument();
  });
});

describe('O que a demonstração não muda (FE-148)', () => {
  it('Configurações: uma frase no lugar do que é da conta; o que é do espaço continua', async () => {
    asDemo();
    const { container } = renderAt('/configuracoes');
    await settings();
    expect(screen.getByText(LOCKED)).toBeVisible();
    await waitFor(() =>
      expect(sections()).toEqual(['Espaço', 'App no celular', 'Histórico', 'Seus dados']),
    );
    expect(await axe(container)).toHaveNoViolations();
  });

  it('Configurações da conta comum continuam inteiras', async () => {
    renderAt('/configuracoes');
    await settings();
    expect(screen.queryByText(LOCKED)).not.toBeInTheDocument();
    expect(sections()).toHaveLength(11);
  });

  it.each([
    ['/configuracoes/agentes', 'Agentes de IA', /agent-grants/],
    [`/autorizar?request=${mockId('oauthRequest', 1)}`, 'Agentes de IA', /oauth/],
  ])(
    '%s: a explicação e o caminho de volta, sem formulário nem busca',
    async (path, title, url) => {
      asDemo();
      seedOAuthRequest(db);
      const { container, requests } = renderAt(path);
      expect(await screen.findByText(LOCKED)).toBeVisible();
      expect(screen.getByRole('heading', { level: 1, name: new RegExp(title) })).toBeVisible();
      expect(screen.getByRole('link', { name: 'Voltar para o início' })).toHaveAttribute(
        'href',
        '/',
      );
      expect(within(screen.getByRole('main')).queryByRole('button')).not.toBeInTheDocument();
      expect(requests.filter((r) => url.test(r))).toEqual([]);
      expect(await axe(container)).toHaveNoViolations();
    },
  );

  it('403 DEMO_ACCOUNT que escapar mostra a mensagem do catálogo', () => {
    expect(errorMessage(new ApiError({ status: 403, code: 'DEMO_ACCOUNT', message: 'x' }))).toBe(
      'Isso não está disponível na conta de demonstração.',
    );
  });
});

describe('Ciclo que sumiu depois das 5h (FE-148)', () => {
  it('leva ao ciclo atual, com o aviso, e sem passar por "não encontrado"', async () => {
    asDemo();
    renderAt(`/ciclos/${GONE}/lancamentos`);
    expect(await screen.findByText(REBUILT)).toBeVisible();
    await waitFor(() => expect(window.location.pathname).toBe(`/ciclos/${SEED.cycles.open}`));
    expect(await screen.findByRole('region', { name: 'Resumo do mês' })).toBeVisible();
    expect(screen.queryByText('Ciclo não encontrado.')).not.toBeInTheDocument();
  });

  it('aba aberta de um dia para o outro: ao voltar, abre o ciclo refeito sem sair da conta', async () => {
    asDemo();
    renderAt(`/ciclos/${SEED.cycles.open}`);
    await screen.findByRole('region', { name: 'Resumo do mês' });

    // Às 5h, os mesmos ciclos com outros ids.
    // Dois dias seguidos: a segunda vez funciona como a primeira.
    for (const day of [1, 2]) {
      const renewed = mockId('cycle', 50 + day);
      db.cycles.find((c) => c.status === 'open')!.id = renewed;
      comeBack(day * 60_000);
      await waitFor(() => expect(window.location.pathname).toBe(`/ciclos/${renewed}`));
      expect(await screen.findByRole('region', { name: 'Resumo do mês' })).toBeVisible();
      expect(screen.getAllByText(REBUILT)).toHaveLength(day);
    }
    expect(store.getState().status).toBe('authenticated');
  });

  it('um segundo 404 seguido mostra "não encontrado", sem laço', async () => {
    asDemo();
    server.use(
      http.get(wsUrl('/cycles/:id'), () =>
        HttpResponse.json({ error: { code: 'NOT_FOUND', message: 'x' } }, { status: 404 }),
      ),
    );
    const { requests } = renderAt(`/ciclos/${GONE}`);
    expect(await screen.findByRole('heading', { name: 'Ciclo não encontrado.' })).toBeVisible();
    expect(window.location.pathname).toBe(`/ciclos/${SEED.cycles.open}`);
    expect(requests.filter((r) => r.endsWith(`/cycles/${GONE}`))).toHaveLength(1);
    expect(screen.getAllByText(REBUILT)).toHaveLength(1);
  });

  it('na conta comum, "não encontrado" como antes, também ao voltar para a aba', async () => {
    const { requests } = renderAt(`/ciclos/${GONE}`);
    expect(await screen.findByRole('heading', { name: 'Ciclo não encontrado.' })).toBeVisible();
    expect(window.location.pathname).toBe(`/ciclos/${GONE}`);
    expect(screen.queryByText(REBUILT)).not.toBeInTheDocument();

    // Voltar busca de novo o que está na tela (FE-152), e a tela continua a mesma.
    const before = requests.length;
    comeBack(60_000);
    await waitFor(() => expect(requests.length).toBeGreaterThan(before));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.getByRole('heading', { name: 'Ciclo não encontrado.' })).toBeVisible();
    expect(window.location.pathname).toBe(`/ciclos/${GONE}`);
    expect(screen.queryByText(REBUILT)).not.toBeInTheDocument();
  });
});
