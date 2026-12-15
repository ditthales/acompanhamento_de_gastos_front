import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiUrl, MOCK_ACCESS_TOKEN } from '@/test/handlers';
import { server } from '@/test/server';
import { api, buildQuery, registerSession, type SessionBridge } from '../client';
import { ApiError } from '../errors';

function errorBody(code: string, extra: Record<string, unknown> = {}) {
  return {
    error: { code, message: `mensagem do servidor ${code}`, request_id: 'req-1', ...extra },
  };
}

/** Sessão de teste: o refresh usa o próprio cliente, como a sessão real (FE-003) fará. */
function fakeSession(initialToken: string | null = 'expired-token') {
  let token = initialToken;
  const bridge = {
    getAccessToken: () => token,
    refresh: vi.fn(async () => {
      const res = await api.post<{ access_token: string }>('/v1/auth/refresh');
      token = res.access_token;
    }),
    clear: vi.fn(() => {
      token = null;
    }),
  } satisfies SessionBridge;
  return bridge;
}

/** Handler que responde `TOKEN_EXPIRED` enquanto o token não for o renovado. */
function protectedRoute(path: string, data: Record<string, unknown>) {
  const calls: (string | null)[] = [];
  server.use(
    http.get(apiUrl(path), ({ request }) => {
      const auth = request.headers.get('Authorization');
      calls.push(auth);
      if (auth !== `Bearer ${MOCK_ACCESS_TOKEN}`) {
        return HttpResponse.json(errorBody('TOKEN_EXPIRED'), { status: 401 });
      }
      return HttpResponse.json(data);
    }),
  );
  return calls;
}

let unregister: () => void = () => undefined;
afterEach(() => unregister());

describe('apiFetch', () => {
  it('devolve o JSON e manda o Bearer da sessão', async () => {
    const session = fakeSession('abc');
    unregister = registerSession(session);
    let auth: string | null = null;
    server.use(
      http.get(apiUrl('/v1/me'), ({ request }) => {
        auth = request.headers.get('Authorization');
        return HttpResponse.json({ id: 'u1' });
      }),
    );

    await expect(api.get('/v1/me')).resolves.toEqual({ id: 'u1' });
    expect(auth).toBe('Bearer abc');
  });

  it('204 devolve undefined', async () => {
    server.use(http.delete(apiUrl('/v1/x/1'), () => new HttpResponse(null, { status: 204 })));
    await expect(api.delete('/v1/x/1')).resolves.toBeUndefined();
  });

  it('manda o corpo como JSON', async () => {
    let received: unknown;
    let contentType: string | null = null;
    server.use(
      http.post(apiUrl('/v1/things'), async ({ request }) => {
        contentType = request.headers.get('Content-Type');
        received = await request.json();
        return HttpResponse.json({ ok: true }, { status: 201 });
      }),
    );
    await api.post('/v1/things', { amount_cents: 12990 });
    expect(received).toEqual({ amount_cents: 12990 });
    expect(contentType).toBe('application/json');
  });

  it('400 com details vira ApiError com os campos', async () => {
    server.use(
      http.post(apiUrl('/v1/things'), () =>
        HttpResponse.json(
          errorBody('VALIDATION_ERROR', {
            details: [
              { field: 'amount_cents', issue: 'must be an integer' },
              { field: 'occurred_on', issue: 'required' },
            ],
          }),
          { status: 400 },
        ),
      ),
    );

    const error = await api.post('/v1/things', {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
      message: 'mensagem do servidor VALIDATION_ERROR',
      requestId: 'req-1',
      details: [
        { field: 'amount_cents', issue: 'must be an integer' },
        { field: 'occurred_on', issue: 'required' },
      ],
    });
  });

  it('usa o X-Request-Id do cabeçalho quando o corpo não traz request_id', async () => {
    server.use(
      http.get(apiUrl('/v1/x'), () =>
        HttpResponse.json(
          { error: { code: 'INTERNAL', message: 'Erro inesperado.' } },
          { status: 500, headers: { 'X-Request-Id': 'from-header' } },
        ),
      ),
    );
    await expect(api.get('/v1/x')).rejects.toMatchObject({ requestId: 'from-header' });
  });

  it('resposta de erro sem JSON vira NETWORK', async () => {
    server.use(
      http.get(apiUrl('/v1/x'), () => new HttpResponse('<html>502</html>', { status: 502 })),
    );
    await expect(api.get('/v1/x')).rejects.toMatchObject({ status: 502, code: 'NETWORK' });
  });

  it('falha de rede vira ApiError status 0 NETWORK', async () => {
    server.use(http.get(apiUrl('/v1/x'), () => HttpResponse.error()));
    await expect(api.get('/v1/x')).rejects.toMatchObject({ status: 0, code: 'NETWORK' });
  });

  it('429 expõe retryAfter', async () => {
    server.use(
      http.post(apiUrl('/v1/auth/login'), () =>
        HttpResponse.json(errorBody('RATE_LIMITED'), {
          status: 429,
          headers: { 'Retry-After': '42' },
        }),
      ),
    );
    await expect(api.post('/v1/auth/login', {})).rejects.toMatchObject({
      status: 429,
      code: 'RATE_LIMITED',
      retryAfter: 42,
    });
  });

  it('lista na query vira chave repetida e undefined some', async () => {
    let url = '';
    server.use(
      http.get(apiUrl('/v1/transactions'), ({ request }) => {
        url = request.url;
        return HttpResponse.json({ items: [] });
      }),
    );
    await api.get('/v1/transactions', {
      query: { account_id: ['a', 'b'], cycle_id: undefined, limit: 50 },
    });
    expect(new URL(url).search).toBe('?account_id=a&account_id=b&limit=50');
  });
});

describe('buildQuery', () => {
  it('omite null, undefined e devolve vazio sem parâmetros', () => {
    expect(buildQuery(undefined)).toBe('');
    expect(buildQuery({ a: undefined, b: null })).toBe('');
    expect(buildQuery({ q: 'café & pão', ok: true })).toBe('?q=caf%C3%A9+%26+p%C3%A3o&ok=true');
  });
});

describe('cabeçalhos e credenciais das rotas de autenticação', () => {
  /** O que o cliente passou ao fetch, por caminho. */
  function spyFetch() {
    const spy = vi.spyOn(globalThis, 'fetch');
    return (path: string) => {
      const call = spy.mock.calls.find(([input]) =>
        (input instanceof Request ? input.url : input.toString()).includes(path),
      );
      const init = call?.[1] ?? {};
      return { headers: new Headers(init.headers), credentials: init.credentials };
    };
  }

  it('refresh e logout enviam X-Requested-With: fetch e credentials include', async () => {
    unregister = registerSession(fakeSession('abc'));
    server.use(http.post(apiUrl('/v1/auth/logout'), () => new HttpResponse(null, { status: 204 })));
    const sent = spyFetch();

    await api.post('/v1/auth/refresh');
    await api.post('/v1/auth/logout', { all_sessions: true });

    for (const path of ['/v1/auth/refresh', '/v1/auth/logout']) {
      const { headers, credentials } = sent(path);
      expect(headers.get('X-Requested-With')).toBe('fetch');
      expect(credentials).toBe('include');
      // /v1/auth/* não leva o access token.
      expect(headers.get('Authorization')).toBeNull();
    }
  });

  it('login não leva X-Requested-With; rotas de dados não mandam o cookie', async () => {
    unregister = registerSession(fakeSession('abc'));
    server.use(
      http.post(apiUrl('/v1/auth/login'), () => HttpResponse.json({ access_token: 't' })),
      http.get(apiUrl('/v1/me'), () => HttpResponse.json({})),
    );
    const sent = spyFetch();

    await api.post('/v1/auth/login', { email: 'a@b.c', password: 'x' });
    await api.get('/v1/me');

    expect(sent('/v1/auth/login').headers.get('X-Requested-With')).toBeNull();
    expect(sent('/v1/auth/login').credentials).toBe('include');
    expect(sent('/v1/me').credentials).toBe('same-origin');
  });
});

describe('renovação da sessão', () => {
  it('401 TOKEN_EXPIRED chama refresh, repete a requisição e devolve o resultado', async () => {
    const session = fakeSession();
    unregister = registerSession(session);
    const calls = protectedRoute('/v1/me', { id: 'u1' });

    await expect(api.get('/v1/me')).resolves.toEqual({ id: 'u1' });
    expect(session.refresh).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(['Bearer expired-token', `Bearer ${MOCK_ACCESS_TOKEN}`]);
  });

  it('refresh falha: limpa a sessão e propaga UNAUTHENTICATED', async () => {
    const session = fakeSession();
    unregister = registerSession(session);
    protectedRoute('/v1/me', {});
    server.use(
      http.post(apiUrl('/v1/auth/refresh'), () =>
        HttpResponse.json(errorBody('INVALID_REFRESH_TOKEN'), { status: 401 }),
      ),
    );

    await expect(api.get('/v1/me')).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
    });
    expect(session.refresh).toHaveBeenCalledTimes(1);
    expect(session.clear).toHaveBeenCalledTimes(1);
  });

  it('duas requisições com TOKEN_EXPIRED ao mesmo tempo disparam um refresh só', async () => {
    const session = fakeSession();
    unregister = registerSession(session);
    let refreshes = 0;
    server.use(
      http.post(apiUrl('/v1/auth/refresh'), async () => {
        refreshes += 1;
        await new Promise((resolve) => setTimeout(resolve, 10));
        return HttpResponse.json({ access_token: MOCK_ACCESS_TOKEN });
      }),
    );
    protectedRoute('/v1/me', { id: 'u1' });
    protectedRoute('/v1/workspaces/ws1', { id: 'ws1' });

    const results = await Promise.all([api.get('/v1/me'), api.get('/v1/workspaces/ws1')]);

    expect(results).toEqual([{ id: 'u1' }, { id: 'ws1' }]);
    expect(refreshes).toBe(1);
    expect(session.refresh).toHaveBeenCalledTimes(1);
  });

  it('repete só uma vez: TOKEN_EXPIRED de novo depois do refresh é lançado', async () => {
    const session = fakeSession();
    unregister = registerSession(session);
    let calls = 0;
    server.use(
      http.get(apiUrl('/v1/me'), () => {
        calls += 1;
        return HttpResponse.json(errorBody('TOKEN_EXPIRED'), { status: 401 });
      }),
    );

    await expect(api.get('/v1/me')).rejects.toMatchObject({ code: 'TOKEN_EXPIRED' });
    expect(calls).toBe(2);
    expect(session.refresh).toHaveBeenCalledTimes(1);
  });

  it('401 INVALID_CREDENTIALS não dispara renovação', async () => {
    const session = fakeSession();
    unregister = registerSession(session);
    server.use(
      http.post(apiUrl('/v1/auth/login'), () =>
        HttpResponse.json(errorBody('INVALID_CREDENTIALS'), { status: 401 }),
      ),
      http.patch(apiUrl('/v1/me'), () =>
        HttpResponse.json(errorBody('INVALID_CREDENTIALS'), { status: 401 }),
      ),
    );

    await expect(api.post('/v1/auth/login', {})).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    await expect(api.patch('/v1/me', { password: 'x' })).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    expect(session.refresh).not.toHaveBeenCalled();
  });

  it('TOKEN_EXPIRED em /v1/auth/* não tenta renovar', async () => {
    const session = fakeSession();
    unregister = registerSession(session);
    server.use(
      http.post(apiUrl('/v1/auth/logout'), () =>
        HttpResponse.json(errorBody('TOKEN_EXPIRED'), { status: 401 }),
      ),
    );
    await expect(api.post('/v1/auth/logout')).rejects.toMatchObject({ code: 'TOKEN_EXPIRED' });
    expect(session.refresh).not.toHaveBeenCalled();
  });
});
