import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { APP_STORAGE_PREFIX } from '@/lib/storage';
import { accountsOnDevice, db, startSession } from '@/test/db';
import { apiUrl, errorResponse } from '@/test/handlers/shared';
import { mockId } from '@/test/factories';
import { SEED } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub, spyRefresh } from '@/test/session';
import { LOGOUT_TIMEOUT_MS } from '../pending-logout';
import { createSessionStore, type SessionStore } from '../session-store';

const MARK = `${APP_STORAGE_PREFIX}pending-logout`;
const NOTICE =
  'Você saiu neste aparelho. Falta avisar o servidor; faremos isso quando a internet voltar.';

type Answer = 'ok' | 'network' | 'hang' | number;
let answer: Answer;
/** Pedidos que chegaram ao `logout` e ao `login`, na ordem. */
let calls: { path: string; body: unknown }[];

const logouts = () => calls.filter((call) => call.path === 'logout');
const stores: SessionStore[] = [];
function newStore(hub = createChannelHub()) {
  const store = createSessionStore({ createChannel: () => hub.channel() });
  stores.push(store);
  return store;
}
const goOnline = () => act(() => void window.dispatchEvent(new Event('online')));

beforeEach(() => {
  answer = 'network';
  calls = [];
  server.use(
    http.post(apiUrl('/v1/auth/logout'), async ({ request }) => {
      const text = await request.text();
      calls.push({ path: 'logout', body: text ? JSON.parse(text) : null });
      if (answer === 'network') return HttpResponse.error();
      if (answer === 'hang') return new Promise<never>(() => undefined);
      if (answer === 'ok') {
        db.auth.signedIn = false;
        return new HttpResponse(null, { status: 204 });
      }
      return errorResponse(answer, answer === 401 ? 'INVALID_REFRESH_TOKEN' : 'INTERNAL');
    }),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  stores.splice(0).forEach((store) => store.stop());
  localStorage.clear();
});

async function signedIn(hub?: ReturnType<typeof createChannelHub>) {
  const store = newStore(hub);
  await store.start();
  expect(store.getState().status).toBe('authenticated');
  return store;
}

describe('saída pendente (FE-102)', () => {
  it('falha de rede grava a marca, só com o id da conta, e o app não renova ao abrir', async () => {
    const store = await signedIn();
    await store.logout();
    expect(store.getState()).toMatchObject({ status: 'anonymous', pendingLogout: true });
    expect(localStorage.getItem(MARK)).toBe(`[{"user_id":"${SEED.user}"}]`);
    store.stop();

    const refresh = spyRefresh();
    const reopened = newStore();
    await reopened.start();
    expect(refresh.calls).toBe(0);
    expect(reopened.getState()).toMatchObject({
      status: 'anonymous',
      pendingLogout: true,
      signedOutBy: 'logout',
    });
    // Tentou sair de novo ao abrir.
    expect(logouts()).toHaveLength(2);
  });

  it.each([500, 503, 429])('%i também deixa a saída pendente', async (status) => {
    answer = status;
    const store = await signedIn();
    await store.logout();
    expect(store.getState().pendingLogout).toBe(true);
  });

  it('401 no logout conta como feito', async () => {
    answer = 401;
    const store = await signedIn();
    await store.logout();
    expect(store.getState().pendingLogout).toBeUndefined();
    expect(localStorage.getItem(MARK)).toBeNull();
  });

  it('servidor que não responde não prende a tela', async () => {
    answer = 'hang';
    const store = await signedIn();
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      expect(ms).toBe(LOGOUT_TIMEOUT_MS);
      return AbortSignal.abort(new DOMException('tempo esgotado', 'TimeoutError'));
    });
    await store.logout();
    expect(store.getState()).toMatchObject({ status: 'anonymous', pendingLogout: true });
  });

  it('a volta da conexão encerra a sessão no servidor e limpa a marca, uma tentativa por vez', async () => {
    const store = await signedIn();
    await store.logout();
    expect(db.auth.signedIn).toBe(true);

    answer = 'ok';
    goOnline();
    goOnline();
    await waitFor(() => expect(store.getState().pendingLogout).toBeUndefined());
    expect(localStorage.getItem(MARK)).toBeNull();
    expect(db.auth.signedIn).toBe(false);
    expect(logouts()).toHaveLength(2);

    goOnline();
    expect(logouts()).toHaveLength(2);
  });

  it('sair de todos os dispositivos é lembrado com a opção', async () => {
    const store = await signedIn();
    await store.logout({ allSessions: true });
    answer = 'ok';
    goOnline();
    await waitFor(() => expect(localStorage.getItem(MARK)).toBeNull());
    expect(logouts().map((call) => call.body)).toEqual([
      { user_id: SEED.user, all_sessions: true },
      { user_id: SEED.user, all_sessions: true },
    ]);
  });

  it('ao abrir com o servidor de volta, sai antes de tentar renovar', async () => {
    const store = await signedIn();
    await store.logout();
    store.stop();
    answer = 'ok';

    const reopened = newStore();
    await reopened.start();
    expect(reopened.getState().status).toBe('anonymous');
    expect(reopened.getState().pendingLogout).toBeUndefined();
    expect(db.auth.signedIn).toBe(false);
  });

  it('duas abas: as duas avisam, e a marca limpa em uma some na outra', async () => {
    const hub = createChannelHub();
    const [tabA, tabB] = [await signedIn(hub), await signedIn(hub)];
    await tabA.logout();
    expect(tabA.getState().pendingLogout).toBe(true);
    expect(tabB.getState()).toMatchObject({ status: 'anonymous', pendingLogout: true });
    tabA.stop();

    // A outra aba conseguiu sair: o navegador avisa esta pelo evento `storage`.
    localStorage.removeItem(MARK);
    window.dispatchEvent(new StorageEvent('storage', { key: MARK, newValue: null }));
    expect(tabB.getState().pendingLogout).toBeUndefined();
  });

  it('localStorage bloqueado: só limpa a sessão, sem aviso', async () => {
    const store = await signedIn();
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('bloqueado', 'SecurityError');
    });
    await store.logout();
    expect(store.getState().status).toBe('anonymous');
    expect(store.getState().pendingLogout).toBeUndefined();
  });

  it('com Web Locks, sair e entrar usam a mesma trava; negada, segue sem ela', async () => {
    const request = vi.fn((_name: string, task: () => Promise<unknown>) => task());
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
    try {
      const store = await signedIn();
      await store.logout();
      expect(request).toHaveBeenCalledWith('session-cookie', expect.any(Function));

      request.mockRejectedValue(new DOMException('negado', 'SecurityError'));
      answer = 'ok';
      goOnline();
      await waitFor(() => expect(localStorage.getItem(MARK)).toBeNull());
    } finally {
      Reflect.deleteProperty(navigator, 'locks');
    }
  });
});

describe('saída pendente com várias contas (FE-172)', () => {
  const bia = mockId('user', 2);

  it('a de uma conta não impede nem atrasa a outra, e encerra só a dela', async () => {
    startSession(bia);
    const store = await signedIn();
    expect(store.getState().user?.id).toBe(bia);
    await store.switchAccount(SEED.user);
    await store.logout();
    expect(localStorage.getItem(MARK)).toBe(`[{"user_id":"${SEED.user}"}]`);

    // A saída da Ana continua sem resposta, e a Bia entra assim mesmo.
    answer = 'hang';
    await store.switchAccount(bia);
    expect(store.getState()).toMatchObject({ status: 'authenticated', user: { id: bia } });
    store.stop();

    server.resetHandlers();
    const reopened = await signedIn();
    expect(reopened.getState().user?.id).toBe(bia);
    await waitFor(() => expect(localStorage.getItem(MARK)).toBeNull());
    expect(accountsOnDevice()).toEqual([bia]);
  });

  it('quem saiu e ainda está com a saída pendente não volta sem senha', async () => {
    startSession(bia);
    const store = await signedIn();
    await store.logout();
    await expect(store.switchAccount(bia)).rejects.toMatchObject({ status: 401 });
    expect(store.getState().status).toBe('anonymous');
  });

  it('a marca de uma versão anterior, sem dizer de quem, continua valendo', async () => {
    localStorage.setItem(MARK, '{"all_sessions":true}');
    const store = newStore();
    await store.start();
    expect(store.getState()).toMatchObject({ status: 'anonymous', pendingLogout: true });
    expect(logouts().map((call) => call.body)).toEqual([{ all_sessions: true }]);
  });

  it('sair de todas sem resposta é lembrado e impede todas', async () => {
    startSession(bia);
    const store = await signedIn();
    await store.logout({ allAccounts: true });
    expect(localStorage.getItem(MARK)).toBe('[{"all_accounts":true}]');
    await expect(store.switchAccount(SEED.user)).rejects.toMatchObject({ status: 401 });
    server.resetHandlers();
    goOnline();
    await waitFor(() => expect(localStorage.getItem(MARK)).toBeNull());
    expect(accountsOnDevice()).toEqual([]);
  });
});

describe('tela de entrada com a saída pendente (FE-102)', () => {
  async function openSignIn() {
    const before = await signedIn();
    await before.logout();
    before.stop();
    window.history.replaceState(null, '', '/reservas');
    const user = userEvent.setup();
    const store = newStore();
    const { container } = render(<App sessionStore={store} queryClient={createQueryClient()} />);
    expect(await screen.findByText(NOTICE)).toBeVisible();
    // Quem entrar depois não cai na tela de quem saiu.
    expect(window.location.pathname + window.location.search).toBe('/entrar');
    const signIn = async (password: string) => {
      await user.type(await screen.findByLabelText(/^E-mail/), 'ana@exemplo.com');
      await user.type(screen.getByLabelText(/^Senha/), password);
      await user.click(screen.getByRole('button', { name: 'Entrar' }));
    };
    return { store, container, signIn };
  }
  const password = () => db.users.find((user) => user.email === 'ana@exemplo.com')!.password;

  it('avisa, sem violações de acessibilidade, e o aviso some quando a saída passa', async () => {
    const { container } = await openSignIn();
    expect(await axe(container)).toHaveNoViolations();
    answer = 'ok';
    goOnline();
    await waitFor(() => expect(screen.queryByText(NOTICE)).toBeNull());
    expect(screen.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  });

  it('entrar de novo limpa a marca, e a conexão que volta depois não encerra a sessão nova', async () => {
    const { store, signIn } = await openSignIn();
    await signIn(password());
    // Espera chegar ao ciclo: uma navegação ainda em curso mudaria a URL do teste seguinte.
    expect(await screen.findByRole('heading', { name: 'dez-26-jan-27' })).toBeVisible();
    expect(store.getState().status).toBe('authenticated');
    expect(localStorage.getItem(MARK)).toBeNull();

    const before = logouts().length;
    answer = 'ok';
    goOnline();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(logouts()).toHaveLength(before);
    expect(db.auth.signedIn).toBe(true);
  });

  it('senha errada mantém a saída pendente', async () => {
    const { signIn } = await openSignIn();
    await signIn('senha-errada-123');
    expect(await screen.findByText('E-mail ou senha incorretos.')).toBeVisible();
    expect(screen.getByText(NOTICE)).toBeVisible();
    expect(localStorage.getItem(MARK)).not.toBeNull();
  });

  it('o login espera a saída em curso, para ela não apagar o cookie novo', async () => {
    const { store, signIn } = await openSignIn();
    const order: string[] = [];
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    server.use(
      http.post(apiUrl('/v1/auth/logout'), async () => {
        order.push('sai');
        await gate;
        db.auth.signedIn = false;
        order.push('saiu');
        return new HttpResponse(null, { status: 204 });
      }),
      http.post(apiUrl('/v1/auth/login'), () => {
        order.push('entra');
        return undefined;
      }),
    );
    goOnline();
    await waitFor(() => expect(order).toEqual(['sai']));
    await signIn(password());
    expect(order).toEqual(['sai']);
    release();
    // Espera chegar ao ciclo: uma navegação ainda em curso mudaria a URL do teste seguinte.
    expect(await screen.findByRole('heading', { name: 'dez-26-jan-27' })).toBeVisible();
    expect(store.getState().status).toBe('authenticated');
    expect(order).toEqual(['sai', 'saiu', 'entra']);
    expect(db.auth.signedIn).toBe(true);
  });
});
