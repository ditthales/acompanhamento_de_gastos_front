import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api/client';
import { apiUrl, MOCK_ACCESS_TOKEN, mockAuthResponse, mockMe } from '@/test/handlers';
import { db } from '@/test/db';
import { server } from '@/test/server';
import { createChannelHub, spyRefresh } from '@/test/session';
import { createSessionStore, REFRESH_RETRY_MS, type SessionStore } from '../session-store';

const stores: SessionStore[] = [];
function newStore(hub = createChannelHub()) {
  const store = createSessionStore({ createChannel: () => hub.channel() });
  stores.push(store);
  return store;
}

afterEach(() => {
  stores.splice(0).forEach((store) => store.stop());
  vi.useRealTimers();
  localStorage.clear();
  sessionStorage.clear();
});

describe('boot', () => {
  it('refresh 200 → authenticated com o usuário de /v1/me', async () => {
    const store = newStore();
    expect(store.getState().status).toBe('loading');

    await store.start();

    expect(store.getState()).toEqual({
      status: 'authenticated',
      user: {
        id: mockMe.id,
        email: mockMe.email,
        display_name: 'Ana',
        locale: 'pt-BR',
        timezone: 'America/Sao_Paulo',
        email_verified_at: mockMe.email_verified_at,
        is_demo: false,
      },
      workspaceId: mockMe.default_workspace_id,
      role: 'owner',
      workspaces: mockMe.workspaces,
    });
    expect(store.getAccessToken()).toBe(MOCK_ACCESS_TOKEN);
  });

  it('refresh 401 → anonymous, sem chamar /v1/me', async () => {
    db.auth.signedIn = false;
    let meCalls = 0;
    server.use(
      http.get(apiUrl('/v1/me'), () => {
        meCalls += 1;
        return HttpResponse.json(mockMe);
      }),
    );
    const store = newStore();

    await store.start();

    expect(store.getState().status).toBe('anonymous');
    expect(store.getAccessToken()).toBeNull();
    expect(meCalls).toBe(0);
  });

  it('start, stop e start de novo (StrictMode) fazem um refresh só', async () => {
    const refresh = spyRefresh();
    const store = newStore();

    const first = store.start();
    store.stop();
    const second = store.start();
    await Promise.all([first, second]);

    expect(refresh.calls).toBe(1);
    expect(store.getState().status).toBe('authenticated');
  });

  it('nenhum token vai para localStorage nem sessionStorage', async () => {
    const store = newStore();
    await store.start();
    await store.login(mockAuthResponse);

    const stored = [localStorage, sessionStorage]
      .flatMap((storage) => Object.keys(storage).map((key) => storage.getItem(key) ?? ''))
      .join('\n');
    expect(stored).not.toContain(MOCK_ACCESS_TOKEN);
  });
});

describe('ponte com o cliente HTTP', () => {
  it('as requisições levam o Bearer do store', async () => {
    let auth: string | null = null;
    server.use(
      http.get(apiUrl('/v1/workspaces/w1/accounts'), ({ request }) => {
        auth = request.headers.get('Authorization');
        return HttpResponse.json({ items: [] });
      }),
    );
    const store = newStore();
    await store.start();

    await api.get('/v1/workspaces/w1/accounts');
    expect(auth).toBe(`Bearer ${MOCK_ACCESS_TOKEN}`);
  });

  it('renovação recusada pelo cliente (TOKEN_EXPIRED + refresh 401) deixa anonymous', async () => {
    const store = newStore();
    await store.start();
    const signedOut = vi.fn();
    store.onSignedOut(signedOut);
    db.auth.signedIn = false;
    server.use(
      http.get(apiUrl('/v1/x'), () =>
        HttpResponse.json(
          { error: { code: 'TOKEN_EXPIRED', message: 'Expirou.' } },
          { status: 401 },
        ),
      ),
    );

    await expect(api.get('/v1/x')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(store.getState().status).toBe('anonymous');
    expect(signedOut).toHaveBeenCalledOnce();
  });
});

describe('renovação proativa', () => {
  it('dispara 60 s antes do vencimento e reagenda', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const refresh = spyRefresh();
    const store = newStore();
    await store.start();
    expect(refresh.calls).toBe(1);

    // expires_in = 900 s → renova em 840 s.
    await vi.advanceTimersByTimeAsync(839_000);
    expect(refresh.calls).toBe(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(refresh.calls).toBe(2);

    // A renovação reagenda para mais 840 s.
    await vi.advanceTimersByTimeAsync(840_000);
    expect(refresh.calls).toBe(3);
    expect(store.getState().status).toBe('authenticated');
  });

  it('refresh 401 no timer → anonymous', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    spyRefresh();
    const store = newStore();
    await store.start();

    db.auth.signedIn = false;
    await vi.advanceTimersByTimeAsync(840_000);

    expect(store.getState().status).toBe('anonymous');
  });

  it('falha de rede no timer tenta de novo enquanto o token vale', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    let offline = false;
    const refresh = spyRefresh(() => (offline ? 'network' : null));
    const store = newStore();
    await store.start();

    offline = true;
    await vi.advanceTimersByTimeAsync(840_000);
    expect(refresh.calls).toBe(2);
    expect(store.getState().status).toBe('authenticated');

    offline = false;
    await vi.advanceTimersByTimeAsync(REFRESH_RETRY_MS);
    expect(refresh.calls).toBe(3);
    expect(store.getState().status).toBe('authenticated');
  });

  it('stop cancela o timer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const refresh = spyRefresh();
    const store = newStore();
    await store.start();
    store.stop();

    await vi.advanceTimersByTimeAsync(900_000);
    expect(refresh.calls).toBe(1);
  });
});

describe('várias abas', () => {
  it('mensagem de logout no canal limpa a sessão', async () => {
    const hub = createChannelHub();
    const store = newStore(hub);
    await store.start();
    const signedOut = vi.fn();
    store.onSignedOut(signedOut);

    hub.receive({ type: 'logout' });

    expect(store.getState().status).toBe('anonymous');
    expect(store.getAccessToken()).toBeNull();
    expect(signedOut).toHaveBeenCalledOnce();
  });

  it('logout numa aba desloga a outra', async () => {
    const hub = createChannelHub();
    const tabA = newStore(hub);
    const tabB = newStore(hub);
    await Promise.all([tabA.start(), tabB.start()]);

    await tabA.logout();

    expect(tabA.getState().status).toBe('anonymous');
    expect(tabB.getState().status).toBe('anonymous');
    expect(hub.sent).toEqual([{ type: 'logout', account: mockMe.id }]);
  });

  it('login noutra aba faz a aba anônima rodar o boot de novo', async () => {
    db.auth.signedIn = false;
    const hub = createChannelHub();
    const tabA = newStore(hub);
    const tabB = newStore(hub);
    // O cliente HTTP tem uma ponte só por processo: a última aba a iniciar é a que ele usa.
    await tabB.start();
    await tabA.start();
    expect(tabB.getState().status).toBe('anonymous');

    db.auth.signedIn = true; // o login gravou o cookie
    await tabA.login(mockAuthResponse);

    await vi.waitFor(() => expect(tabB.getState().status).toBe('authenticated'));
    expect(hub.sent).toEqual([{ type: 'login', account: mockMe.id }]);
  });
});

describe('login e logout', () => {
  it('login grava usuário e workspace da resposta e o papel de /v1/me', async () => {
    db.auth.signedIn = false;
    const store = newStore();
    await store.start();

    await store.login(mockAuthResponse);

    expect(store.getState()).toMatchObject({
      status: 'authenticated',
      user: mockAuthResponse.user,
      workspaceId: mockAuthResponse.default_workspace_id,
      role: 'owner',
    });
    expect(store.getAccessToken()).toBe(MOCK_ACCESS_TOKEN);
  });

  it('logout chama a API com X-Requested-With e limpa a sessão', async () => {
    let csrf: string | null = null;
    server.use(
      http.post(apiUrl('/v1/auth/logout'), ({ request }) => {
        csrf = request.headers.get('X-Requested-With');
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const store = newStore();
    await store.start();

    await store.logout();

    expect(csrf).toBe('fetch');
    expect(store.getState().status).toBe('anonymous');
    expect(store.getAccessToken()).toBeNull();
  });

  it('logout com a API fora do ar ainda limpa a sessão', async () => {
    server.use(http.post(apiUrl('/v1/auth/logout'), () => HttpResponse.error()));
    const store = newStore();
    await store.start();

    await store.logout();

    expect(store.getState().status).toBe('anonymous');
  });
});

describe('voltar com o acesso vencido (FE-152)', () => {
  it('renova uma vez só, e só se já venceu', async () => {
    const refresh = spyRefresh();
    const store = newStore();
    await store.start();
    expect(refresh.calls).toBe(1);

    document.dispatchEvent(new Event('visibilitychange'));
    await Promise.resolve();
    expect(refresh.calls).toBe(1);

    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 3_600_000);
    document.dispatchEvent(new Event('visibilitychange'));
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(refresh.calls).toBe(2));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(refresh.calls).toBe(2);
    clock.mockRestore();
  });
});
