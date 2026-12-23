import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { api } from '@/api/client';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { db } from '@/test/db';
import { apiUrl, errorResponse } from '@/test/handlers/shared';
import { SEED } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';
import { createSessionStore, type SessionStore } from '../session-store';

type Failure = 'network' | number | null;
/** Como o servidor responde a tudo. `null`: funcionando. */
let down: Failure;
let refreshes: number;
let me: number;

const fail = () =>
  down === 'network'
    ? HttpResponse.error()
    : down === null
      ? undefined
      : errorResponse(down, down === 429 ? 'RATE_LIMITED' : 'INTERNAL');

const stores: SessionStore[] = [];
function newStore() {
  const hub = createChannelHub();
  const store = createSessionStore({ createChannel: () => hub.channel() });
  stores.push(store);
  return store;
}
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const realTimeout = globalThis.setTimeout;
/** Espera a resposta chegar sem mexer no relógio simulado (o `vi.waitFor` o adianta). */
async function until(done: () => boolean) {
  for (let i = 0; i < 500 && !done(); i += 1) {
    await act(() => new Promise<void>((resolve) => realTimeout(resolve, 1)));
  }
  expect(done()).toBe(true);
}
const fakeClock = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });

beforeEach(() => {
  down = null;
  refreshes = 0;
  me = 0;
  server.use(
    // Sem resposta própria, o MSW passa para o handler seguinte.
    http.all(apiUrl('/v1/*'), ({ request }) => {
      if (request.url.endsWith('/auth/refresh')) refreshes += 1;
      if (request.url.endsWith('/v1/me')) me += 1;
      return fail();
    }),
  );
});

afterEach(() => {
  stores.splice(0).forEach((store) => store.stop());
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('abrir com o servidor fora do ar (FE-103)', () => {
  it.each(['network', 500, 503, 429] as const)('%s → unavailable', async (failure) => {
    down = failure;
    const store = newStore();
    await store.start();
    expect(store.getState().status).toBe('unavailable');
  });

  it('401 → anonymous', async () => {
    db.auth.signedIn = false;
    const store = newStore();
    await store.start();
    expect(store.getState().status).toBe('anonymous');
  });

  it('tenta sozinho em 2, 5, 10 e 30 s, e daí a cada 30 s, até abrir', async () => {
    fakeClock();
    down = 503;
    const store = newStore();
    await store.start();
    expect(refreshes).toBe(1);
    let expected = 1;
    for (const wait of [2_000, 5_000, 10_000, 30_000, 30_000]) {
      await advance(wait - 1);
      expect(refreshes).toBe(expected);
      await advance(1);
      expected += 1;
      await until(() => refreshes === expected && vi.getTimerCount() > 0);
    }
    down = null;
    await advance(30_000);
    await until(() => store.getState().status === 'authenticated');

    // A renovação normal continua agendada: 60 s antes dos 15 min.
    const before = refreshes;
    await advance(840_000);
    await until(() => refreshes === before + 1);
  });

  it('429 com Retry-After espera o que o servidor pediu', async () => {
    fakeClock();
    server.use(
      http.post(apiUrl('/v1/auth/refresh'), () => {
        refreshes += 1;
        const res = errorResponse(429, 'RATE_LIMITED');
        res.headers.set('Retry-After', '20');
        return res;
      }),
    );
    const store = newStore();
    await store.start();
    await advance(19_000);
    expect(refreshes).toBe(1);
    await advance(1_000);
    await until(() => refreshes === 2);
  });

  it('/v1/me falhando depois de renovar: repete só o /v1/me', async () => {
    server.use(
      http.get(
        apiUrl('/v1/me'),
        () => {
          me += 1;
          return errorResponse(500, 'INTERNAL');
        },
        { once: true },
      ),
    );
    const store = newStore();
    await store.start();
    expect(store.getState().status).toBe('unavailable');
    await store.retry();
    expect(store.getState().status).toBe('authenticated');
    expect(refreshes).toBe(1);
    expect(me).toBe(2);
  });

  it('a volta da conexão e o botão juntos fazem uma tentativa só', async () => {
    down = 'network';
    const store = newStore();
    await store.start();
    down = null;
    window.dispatchEvent(new Event('online'));
    await store.retry();
    expect(store.getState().status).toBe('authenticated');
    expect(refreshes).toBe(2);
  });
});

function renderApp(path: string) {
  window.history.replaceState(null, '', path);
  const store = newStore();
  const queryClient = createQueryClient();
  const utils = render(<App sessionStore={store} queryClient={queryClient} />);
  return { store, queryClient, user: userEvent.setup(), ...utils };
}

describe('tela de indisponível (FE-103)', () => {
  const PATH = `/ciclos/${SEED.cycles.open}`;

  it('mantém a URL, recebe o foco e abre o ciclo quando o servidor volta', async () => {
    down = 503;
    const { user, container } = renderApp(PATH);
    const title = await screen.findByRole('heading', {
      name: 'Não conseguimos falar com o servidor',
    });
    // O foco vem num efeito, que pode rodar depois de o título aparecer.
    await waitFor(() => expect(title).toHaveFocus());
    expect(window.location.pathname).toBe(PATH);
    expect(await axe(container)).toHaveNoViolations();

    // Ainda fora: a tela fica, e o botão não perde o foco.
    const retry = screen.getByRole('button', { name: 'Tentar de novo' });
    await user.click(retry);
    await waitFor(() => expect(retry).toHaveTextContent('Tentar de novo'));
    expect(retry).toHaveFocus();

    down = null;
    await user.click(retry);
    expect(await screen.findByRole('heading', { name: 'dez-26-jan-27' })).toBeVisible();
    expect(window.location.pathname).toBe(PATH);
  });

  it('sem internet, o texto diz isso', async () => {
    down = 'network';
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    renderApp('/entrar');
    expect(await screen.findByRole('heading', { name: 'Você está sem internet' })).toBeVisible();
  });

  it('401 continua levando para /entrar, com next', async () => {
    db.auth.signedIn = false;
    renderApp(PATH);
    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeVisible();
    expect(window.location.search).toBe(`?next=${encodeURIComponent(PATH)}`);
  });
});

describe('queda no meio do uso (FE-103)', () => {
  const BANNER = 'O servidor não responde. O que você digitou continua aqui.';

  it('access token vencido com o servidor fora: avisa, guarda o formulário e se recupera', async () => {
    const { store, user } = renderApp('/reservas?dialog=nova-reserva');
    const form = await screen.findByRole('form', { name: 'Nova reserva' });
    await user.type(within(form).getByLabelText(/^Nome/), 'Casa');

    fakeClock();
    vi.setSystemTime(Date.now() + 16 * 60_000);
    down = 503;
    await act(() => store.retry());
    expect(screen.getByRole('alert')).toHaveTextContent(BANNER);
    expect(document.documentElement).toHaveAttribute('data-server-down');

    // Um minuto fora do ar: várias tentativas, o mesmo formulário.
    await advance(60_000);
    expect(store.getState()).toMatchObject({ status: 'authenticated', serverDown: true });
    expect(within(form).getByLabelText(/^Nome/)).toHaveValue('Casa');

    down = null;
    await advance(30_000);
    await until(() => store.getState().serverDown === undefined);
    expect(screen.queryByText(BANNER)).toBeNull();
    expect(document.documentElement).not.toHaveAttribute('data-server-down');
    expect(within(form).getByLabelText(/^Nome/)).toHaveValue('Casa');
  });

  it('pedido com token vencido e servidor fora: erro de rede, sem encerrar a sessão', async () => {
    const store = newStore();
    await store.start();
    server.use(http.get(apiUrl('/v1/x'), () => errorResponse(401, 'TOKEN_EXPIRED')));
    server.use(http.post(apiUrl('/v1/auth/refresh'), () => HttpResponse.error()));
    await expect(api.get('/v1/x')).rejects.toMatchObject({ code: 'NETWORK' });
    expect(store.getState()).toMatchObject({ status: 'authenticated', serverDown: true });
  });

  it('401 na volta encerra a sessão', async () => {
    const store = newStore();
    await store.start();
    fakeClock();
    vi.setSystemTime(Date.now() + 16 * 60_000);
    down = 503;
    await store.retry();
    down = null;
    db.auth.signedIn = false;
    await store.retry();
    expect(store.getState().status).toBe('anonymous');
    expect(store.getState().serverDown).toBeUndefined();
  });

  it('na volta, refaz as consultas que falharam', async () => {
    const { store, queryClient } = renderApp('/pessoas');
    await screen.findByRole('heading', { name: 'Pessoas' });
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    const failed = () =>
      queryClient.getQueryCache().findAll({
        type: 'active',
        predicate: (query) => query.state.status === 'error',
      });

    // 400 não se repete sozinho (`shouldRetry`), então a falha aparece na hora.
    down = 400;
    await act(() => queryClient.refetchQueries({ type: 'active' }));
    expect(failed().length).toBeGreaterThan(0);

    fakeClock();
    vi.setSystemTime(Date.now() + 16 * 60_000);
    down = 503;
    await act(() => store.retry());
    down = null;
    await act(() => store.retry());
    await until(() => failed().length === 0);
  });
});
