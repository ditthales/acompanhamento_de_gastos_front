import 'fake-indexeddb/auto';
import { createStore, entries } from 'idb-keyval';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api/client';
import { clearSaved, currentEpoch, save } from '@/features/offline/storage';
import { readPreference, writePreference } from '@/lib/storage';
import { accountsOnDevice, db, startSession } from '@/test/db';
import { mockId } from '@/test/factories';
import { apiUrl, errorResponse } from '@/test/handlers';
import { authBody } from '@/test/handlers/auth';
import { tokenFor } from '@/test/handlers/shared';
import { SEED } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';
import { createSessionStore, type SessionStore } from '../session-store';

const ANA = SEED.user;
const BIA = mockId('user', 2);
const userOf = (id: string) => db.users.find((user) => user.id === id)!;

const stores: SessionStore[] = [];
/** Cada aba tem o seu canal, mas o `sessionStorage` do teste é um só: `newTab` começa sem escolha da aba. */
async function open(hub = createChannelHub()) {
  const store = createSessionStore({ createChannel: () => hub.channel() });
  stores.push(store);
  await store.start();
  return store;
}
const newTab = (hub?: ReturnType<typeof createChannelHub>) => {
  sessionStorage.clear();
  return open(hub);
};
const opened = (store: SessionStore) => store.getState().user?.id ?? store.getState().status;

/** Os `user_id` pedidos à renovação, na ordem. */
function watchRefresh() {
  const asked: unknown[] = [];
  server.use(
    http.post(apiUrl('/v1/auth/refresh'), async ({ request }) => {
      const text = await request.clone().text();
      asked.push(text ? (JSON.parse(text) as { user_id?: string }).user_id : undefined);
      return undefined;
    }),
  );
  return asked;
}

beforeEach(() => {
  // A Ana entrou depois: é a que o servidor abre se ninguém escolher.
  db.auth = { signedIn: true, userId: ANA, others: [BIA] };
});
afterEach(() => {
  stores.splice(0).forEach((store) => store.stop());
  vi.restoreAllMocks();
});

describe('que conta abrir (FE-172)', () => {
  it('sem escolha, a do servidor; depois, a da aba; aba nova, a última usada no aparelho', async () => {
    const asked = watchRefresh();
    const first = await open();
    expect(opened(first)).toBe(ANA);
    await first.switchAccount(BIA);
    first.stop();

    expect(opened(await open())).toBe(BIA);
    expect(opened(await newTab())).toBe(BIA);
    expect(asked).toEqual([undefined, BIA, BIA, BIA]);
  });

  it('só o id da conta fica gravado', async () => {
    const store = await open();
    await store.switchAccount(BIA);
    const stored = JSON.stringify([{ ...localStorage }, { ...sessionStorage }]);
    expect(stored).not.toContain(tokenFor(BIA));
    expect(stored).not.toContain('bia@exemplo.com');
    expect(stored).not.toContain('"Bia"');
  });

  it('a sessão da conta da aba acabou: pede para entrar, sem abrir a outra', async () => {
    const store = await open();
    await store.switchAccount(BIA);
    store.stop();
    db.auth.others = [];
    db.auth = { signedIn: true, userId: ANA };
    expect(opened(await open())).toBe('anonymous');
  });
});

describe('trocar de conta', () => {
  it('abre a outra e limpa o cache, com o token dela nos pedidos', async () => {
    const store = await open();
    const signedOut = vi.fn();
    store.onSignedOut(signedOut);
    const seen: string[] = [];
    store.subscribe(() => seen.push(store.getState().status));

    await store.switchAccount(BIA);

    expect(store.getState()).toMatchObject({ user: { id: BIA, display_name: 'Bia' } });
    expect(store.getAccessToken()).toBe(tokenFor(BIA));
    expect(signedOut).toHaveBeenCalledOnce();
    // As telas da Ana saem antes de as da Bia entrarem.
    expect(seen).toEqual(['loading', 'authenticated']);
    expect(accountsOnDevice()).toEqual([ANA, BIA]);
    await expect(api.get<{ id: string }>('/v1/me')).resolves.toMatchObject({ id: BIA });
  });

  it.each([
    ['sem rede', () => HttpResponse.error()],
    ['com a sessão dela encerrada', () => errorResponse(401, 'INVALID_REFRESH_TOKEN')],
    ['com o servidor fora do ar', () => errorResponse(503, 'INTERNAL')],
  ])('%s, a conta aberta continua como estava', async (_case, answer) => {
    const store = await open();
    const before = store.getState();
    const signedOut = vi.fn();
    store.onSignedOut(signedOut);
    server.use(http.post(apiUrl('/v1/auth/refresh'), answer));

    await expect(store.switchAccount(BIA)).rejects.toBeDefined();

    expect(store.getState()).toBe(before);
    expect(store.getAccessToken()).toBe(tokenFor(ANA));
    expect(readPreference('account')).toBe(ANA);
    expect(signedOut).not.toHaveBeenCalled();
  });

  it('se só os dados da pessoa falharem, também não troca', async () => {
    const store = await open();
    server.use(http.get(apiUrl('/v1/me'), () => errorResponse(500, 'INTERNAL')));
    await expect(store.switchAccount(BIA)).rejects.toMatchObject({ status: 500 });
    expect(opened(store)).toBe(ANA);
  });

  it('a renovação da conta anterior, já a caminho, não vale para a nova', async () => {
    const store = await open();
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    server.use(
      http.post(apiUrl('/v1/auth/refresh'), async ({ request }) => {
        const { user_id } = (await request.clone().json()) as { user_id: string };
        if (user_id === ANA) await gate;
        return undefined;
      }),
    );
    const late = store.refresh();
    await store.switchAccount(BIA);
    release();
    await late;
    expect(store.getAccessToken()).toBe(tokenFor(BIA));
    await store.refresh();
    expect(store.getAccessToken()).toBe(tokenFor(BIA));
  });

  it('um pedido da conta anterior nunca é repetido com o token da nova', async () => {
    const store = await open();
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const tokens: (string | null)[] = [];
    server.use(
      http.patch(apiUrl('/v1/me'), async ({ request }) => {
        tokens.push(request.headers.get('Authorization'));
        await gate;
        return errorResponse(401, 'TOKEN_EXPIRED');
      }),
    );
    const late = api.patch('/v1/me', { display_name: 'Ana Maria' });
    const failed = expect(late).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    await vi.waitFor(() => expect(tokens).toHaveLength(1));
    await store.switchAccount(BIA);
    release();
    await failed;
    expect(tokens).toEqual([`Bearer ${tokenFor(ANA)}`]);
    expect(opened(store)).toBe(BIA);
  });

  it('a resposta que chega depois da troca não é entregue', async () => {
    const store = await open();
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    let arrived = false;
    server.use(
      http.get(apiUrl('/v1/x'), async () => {
        arrived = true;
        await gate;
        return HttpResponse.json({ de: 'Ana' });
      }),
    );
    const failed = expect(api.get('/v1/x')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    await vi.waitFor(() => expect(arrived).toBe(true));
    await store.switchAccount(BIA);
    release();
    await failed;
  });
});

describe('entrar com outra conta aberta', () => {
  it('a nova toma o lugar na aba, e a anterior continua logada', async () => {
    db.auth = { signedIn: true, userId: ANA };
    const store = await open();
    const signedOut = vi.fn();
    store.onSignedOut(signedOut);
    startSession(BIA);
    await store.login(authBody(userOf(BIA)));
    expect(opened(store)).toBe(BIA);
    expect(signedOut).toHaveBeenCalledOnce();
    await store.switchAccount(ANA);
    expect(opened(store)).toBe(ANA);
  });

  it('se os dados da nova não vierem, a que estava aberta continua', async () => {
    const store = await open();
    server.use(http.get(apiUrl('/v1/me'), () => errorResponse(500, 'INTERNAL')));
    await expect(store.login(authBody(userOf(BIA)))).rejects.toMatchObject({ status: 500 });
    expect(opened(store)).toBe(ANA);
    expect(store.getAccessToken()).toBe(tokenFor(ANA));
  });
});

describe('sair', () => {
  it('encerra só a conta aberta, guarda as preferências da outra e não entra nela sozinho', async () => {
    const store = await open();
    await store.switchAccount(BIA);
    writePreference('split-by-category', 'da Bia');
    await store.switchAccount(ANA);
    writePreference('split-by-category', 'da Ana');

    await store.logout();
    expect(store.getState()).toMatchObject({ status: 'anonymous', signedOutBy: 'logout' });
    expect(accountsOnDevice()).toEqual([BIA]);
    store.stop();

    const asked = watchRefresh();
    const reopened = await open();
    expect(opened(reopened)).toBe('anonymous');
    expect(asked).toEqual([]);

    await reopened.switchAccount(BIA);
    expect(readPreference('split-by-category')).toBe('da Bia');
  });

  it('de todas as contas encerra todas e apaga o que é de cada uma', async () => {
    const store = await open();
    writePreference('split-by-category', 'da Ana');
    await store.switchAccount(BIA);
    await store.logout({ allAccounts: true });
    expect(accountsOnDevice()).toEqual([]);
    expect({ ...localStorage }).toEqual({ 'gastos:account': '""' });
  });

  it('outra aba só sai junto se estiver na mesma conta; de todas, sai sempre', async () => {
    const hub = createChannelHub();
    const biaTab = await newTab(hub);
    await biaTab.switchAccount(BIA);
    const anaTab = await newTab(hub);
    await anaTab.switchAccount(ANA);
    const otherAnaTab = await open(hub);
    expect([biaTab, anaTab, otherAnaTab].map(opened)).toEqual([BIA, ANA, ANA]);

    await otherAnaTab.logout();
    expect([biaTab, anaTab].map(opened)).toEqual([BIA, 'anonymous']);

    await otherAnaTab.logout({ allAccounts: true });
    expect(opened(biaTab)).toBe('anonymous');
  });

  it('um login em outra aba leva junto a aba sem conta, e não a que tem outra', async () => {
    const hub = createChannelHub();
    const store = await open(hub);
    await store.switchAccount(BIA);
    hub.receive({ type: 'login', account: ANA });
    expect(opened(store)).toBe(BIA);
    await store.logout();
    hub.receive({ type: 'login', account: ANA });
    await vi.waitFor(() => expect(opened(store)).toBe(ANA));
  });
});

describe('dados guardados no aparelho, por conta', () => {
  const idb = createStore('tudo-acertado', 'saved');
  const savedKeys = async () => (await entries<string, unknown>(idb)).map(([key]) => key);
  const keep = (id: string) =>
    save(
      { user: authBody(userOf(id)).user, workspaces: [], workspaceId: 'w' },
      { queries: [], mutations: [] },
      currentEpoch(),
    );

  beforeEach(async () => {
    await clearSaved();
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) => ({ matches: query === '(display-mode: standalone)' }) as MediaQueryList,
    );
  });

  it('sair de uma mantém os da outra', async () => {
    const store = await open();
    await keep(ANA);
    await keep(BIA);
    await store.logout();
    await vi.waitFor(async () =>
      expect(await savedKeys()).toEqual([`queries:${BIA}:w`, `session:${BIA}`]),
    );
  });

  it('sem rede, troca pelos dados guardados daquela conta', async () => {
    const store = await open();
    await keep(BIA);
    server.use(http.all(apiUrl('/v1/*'), () => HttpResponse.error()));
    await store.switchAccount(BIA);
    expect(store.getState()).toMatchObject({
      status: 'authenticated',
      user: { id: BIA },
      serverDown: true,
      unconfirmed: true,
    });
    expect(store.getAccessToken()).toBeNull();

    server.resetHandlers();
    await store.retry();
    await vi.waitFor(() => expect(store.getState().user?.email).toBe('bia@exemplo.com'));
    expect(store.getState().serverDown).toBeUndefined();
  });

  it('os de uma conta que já não está logada saem ao abrir', async () => {
    await keep(ANA);
    await keep(BIA);
    db.auth = { signedIn: true, userId: ANA };
    await open();
    await vi.waitFor(async () =>
      expect(await savedKeys()).toEqual([`queries:${ANA}:w`, `session:${ANA}`]),
    );
  });
});
