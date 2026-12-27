/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment --
   As respostas cruas da API mockada são lidas como JSON sem tipo; os asserts conferem a forma. */
import { describe, expect, it } from 'vitest';
import type { Transaction, TransactionList } from '@/features/transactions/types';
import { db, setCycles } from '../db';
import { errorOnce } from '../errors';
import {
  makeAccount,
  makeCycle,
  makePlan,
  makeSettlement,
  makeTransaction,
  mockId,
} from '../factories';
import { apiUrl, MOCK_ACCESS_TOKEN, MOCK_WS, SEED } from '../handlers';
import { SEED_PASSWORD, SHARED_WS } from '../seed';

interface CallOptions {
  body?: unknown;
  token?: string | null;
  headers?: Record<string, string>;
}

/** Chamada crua à API mockada, como o cliente (FE-002) faria. */
async function call(method: string, path: string, options: CallOptions = {}) {
  const { body, token = MOCK_ACCESS_TOKEN, headers = {} } = options;
  const res = await fetch(apiUrl(path), {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return {
    status: res.status,
    headers: res.headers,
    json: text ? JSON.parse(text) : null,
  };
}

const ws = (path = '') => `/v1/workspaces/${MOCK_WS}${path}`;

const dinner = {
  type: 'expense',
  description: 'Jantar aniversário',
  amount_cents: 24000,
  occurred_on: '2026-12-12',
  account_id: SEED.accounts.inter,
  split_rule_id: SEED.splitRule,
};

describe('transactions', () => {
  it('POST /transactions + GET /transactions devolve o item criado', async () => {
    const created = await call('POST', ws('/transactions'), { body: dinner });
    expect(created.status).toBe(201);
    const item = created.json as Transaction;
    expect(created.headers.get('Location')).toBe(ws(`/transactions/${item.id}`));
    expect(item).toMatchObject({
      cycle_id: SEED.cycles.open,
      description: 'Jantar aniversário',
      my_amount_cents: 14400,
      shares: [{ person_id: SEED.people.partner, person_name: 'Parceira', amount_cents: 9600 }],
      is_settled: false,
    });

    const list = await call('GET', ws(`/transactions?cycle_id=${SEED.cycles.open}`));
    expect(list.status).toBe(200);
    const body = list.json as TransactionList;
    expect(body.items).toContainEqual(item);
    expect(body.totals.count).toBe(body.items.length);

    const one = await call('GET', ws(`/transactions/${item.id}`));
    expect(one.json).toEqual(item);
  });

  it('valida o corpo com o schema do formulário: 400 VALIDATION_ERROR com details por campo', async () => {
    const res = await call('POST', ws('/transactions'), {
      body: {
        ...dinner,
        description: '',
        amount_cents: 1.5,
        installment_plan_id: mockId('plan', 1),
      },
    });
    expect(res.status).toBe(400);
    expect(res.json.error.code).toBe('VALIDATION_ERROR');
    const fields = (res.json.error.details as { field?: string }[]).map((d) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['description', 'amount_cents']));
    expect(res.json.error.request_id).toBe('mock');
  });

  it('ciclo fechado devolve 409 CYCLE_CLOSED; data sem ciclo devolve 422 no_cycle_for_date', async () => {
    const closed = await call('POST', ws('/transactions'), {
      body: { ...dinner, cycle_id: SEED.cycles.closed },
    });
    expect(closed.status).toBe(409);
    expect(closed.json.error.code).toBe('CYCLE_CLOSED');

    const noCycle = await call('POST', ws('/transactions'), {
      body: { ...dinner, occurred_on: '2030-01-10' },
    });
    expect(noCycle.status).toBe(422);
    expect(noCycle.json.error.details[0]).toMatchObject({
      issue: 'no_cycle_for_date',
      reference_month: '2030-01-01',
    });
  });

  it('débito sem vencimento nasce pago; conta a vencer nasce pendente', async () => {
    const base = { ...dinner, account_id: SEED.accounts.checking, split_rule_id: undefined };
    const paid = await call('POST', ws('/transactions'), { body: base });
    expect(paid.json.is_settled).toBe(true);
    const pending = await call('POST', ws('/transactions'), {
      body: { ...base, due_date: '2026-12-20' },
    });
    expect(pending.json.is_settled).toBe(false);
  });

  it('pagina com next_cursor sem repetir itens', async () => {
    const first = await call('GET', ws('/transactions?limit=2'));
    expect(first.json.items).toHaveLength(2);
    const second = await call('GET', ws(`/transactions?limit=2&cursor=${first.json.next_cursor}`));
    const ids = [...first.json.items, ...second.json.items].map((t: Transaction) => t.id);
    expect(new Set(ids).size).toBe(4);
  });

  it('viewer não escreve: 403 FORBIDDEN', async () => {
    const res = await call('POST', `/v1/workspaces/${SHARED_WS}/transactions`, { body: dinner });
    expect(res.status).toBe(403);
  });
});

describe('errorOnce', () => {
  it('falha só na primeira chamada', async () => {
    errorOnce('POST', '/transactions', 409, 'CYCLE_CLOSED');
    const first = await call('POST', ws('/transactions'), { body: dinner });
    expect(first.status).toBe(409);
    expect(first.json).toEqual({
      error: { code: 'CYCLE_CLOSED', message: 'O ciclo está fechado.', request_id: 'mock' },
    });
    const second = await call('POST', ws('/transactions'), { body: dinner });
    expect(second.status).toBe(201);
  });

  it('aceita caminho completo e details', async () => {
    errorOnce('POST', '/v1/auth/login', 429, 'RATE_LIMITED', [{ issue: 'too_many_attempts' }]);
    const body = { email: 'ana@exemplo.com', password: SEED_PASSWORD };
    const first = await call('POST', '/v1/auth/login', { body, token: null });
    expect(first.status).toBe(429);
    expect(first.json.error.details).toEqual([{ issue: 'too_many_attempts' }]);
    expect((await call('POST', '/v1/auth/login', { body, token: null })).status).toBe(200);
  });
});

describe('auth e perfil (M2)', () => {
  it('cadastro cria a conta, loga e aparece em GET /v1/me com o token devolvido', async () => {
    const res = await call('POST', '/v1/auth/register', {
      token: null,
      body: { email: 'Bruno@Exemplo.com', password: 'outra-senha-longa', display_name: 'Bruno' },
    });
    expect(res.status).toBe(201);
    expect(res.json.user.email).toBe('bruno@exemplo.com');
    const me = await call('GET', '/v1/me', { token: res.json.access_token });
    expect(me.json).toMatchObject({
      display_name: 'Bruno',
      workspaces: [{ id: res.json.default_workspace_id, role: 'owner' }],
    });
    const detail = await call('GET', `/v1/workspaces/${res.json.default_workspace_id}`, {
      token: res.json.access_token,
    });
    expect(detail.json).toMatchObject({ cycles_count: 0, people_count: 0, open_cycle_id: null });
  });

  it('cadastro valida o corpo e recusa e-mail repetido', async () => {
    const short = await call('POST', '/v1/auth/register', {
      token: null,
      body: { email: 'x@exemplo.com', password: '123456789', display_name: 'X' },
    });
    expect(short.status).toBe(400);
    expect(short.json.error.details[0].field).toBe('password');
    const taken = await call('POST', '/v1/auth/register', {
      token: null,
      body: { email: 'ANA@exemplo.com', password: 'uma-senha-longa', display_name: 'Ana' },
    });
    expect(taken.status).toBe(409);
    expect(taken.json.error.code).toBe('EMAIL_TAKEN');
  });

  it('login errado é 401 INVALID_CREDENTIALS; logout desliga o refresh', async () => {
    const wrong = await call('POST', '/v1/auth/login', {
      token: null,
      body: { email: 'ana@exemplo.com', password: 'errada' },
    });
    expect(wrong.status).toBe(401);
    expect(wrong.json.error.code).toBe('INVALID_CREDENTIALS');

    const csrf = { 'X-Requested-With': 'fetch' };
    expect((await call('POST', '/v1/auth/refresh', { token: null, headers: csrf })).json).toEqual({
      access_token: MOCK_ACCESS_TOKEN,
      token_type: 'Bearer',
      expires_in: 900,
    });
    expect((await call('POST', '/v1/auth/logout', { token: null })).status).toBe(400);
    expect((await call('POST', '/v1/auth/logout', { token: null, headers: csrf })).status).toBe(
      204,
    );
    expect(db.auth.signedIn).toBe(false);
    const refresh = await call('POST', '/v1/auth/refresh', { token: null, headers: csrf });
    expect(refresh.json.error.code).toBe('INVALID_REFRESH_TOKEN');
  });

  it('PATCH /v1/me troca o nome (e o da pessoa "eu") e confere a senha atual', async () => {
    const renamed = await call('PATCH', '/v1/me', { body: { display_name: 'Ana Souza' } });
    expect(renamed.json.display_name).toBe('Ana Souza');
    expect(db.people.find((p) => p.id === SEED.people.self)?.name).toBe('Ana Souza');

    const onlyOne = await call('PATCH', '/v1/me', { body: { new_password: 'nova-senha-longa' } });
    expect(onlyOne.status).toBe(400);
    const wrong = await call('PATCH', '/v1/me', {
      body: { current_password: 'errada', new_password: 'nova-senha-longa' },
    });
    expect(wrong.status).toBe(401);
    const email = await call('PATCH', '/v1/me', { body: { email: 'outro@exemplo.com' } });
    expect(email.status).toBe(400);
  });

  it('sem token: 401 UNAUTHENTICATED', async () => {
    expect((await call('GET', '/v1/me', { token: null })).status).toBe(401);
    expect((await call('GET', ws(), { token: null })).json.error.code).toBe('UNAUTHENTICATED');
  });
});

describe('workspaces (M2)', () => {
  it('GET /v1/workspaces lista os workspaces com o papel', async () => {
    const res = await call('GET', '/v1/workspaces');
    expect(res.json.items).toEqual([
      { id: MOCK_WS, name: 'Minhas finanças', currency: 'BRL', role: 'owner', archived_at: null },
      {
        id: SHARED_WS,
        name: 'Finanças da família',
        currency: 'BRL',
        role: 'viewer',
        archived_at: null,
      },
    ]);
  });

  it('GET {ws} conta pelo banco em memória', async () => {
    const res = await call('GET', ws());
    expect(res.json).toMatchObject({
      accounts_count: 3,
      people_count: 3,
      cycles_count: 3,
      open_cycle_id: SEED.cycles.open,
    });
    setCycles([]);
    expect((await call('GET', ws())).json).toMatchObject({ cycles_count: 0, open_cycle_id: null });
  });

  it('PATCH {ws}: owner renomeia, viewer recebe 403 e currency é 400', async () => {
    const ok = await call('PATCH', ws(), { body: { name: 'Finanças da casa' } });
    expect(ok.json).toEqual({
      id: MOCK_WS,
      name: 'Finanças da casa',
      currency: 'BRL',
      role: 'owner',
      archived_at: null,
    });
    expect((await call('GET', '/v1/me')).json.workspaces[0].name).toBe('Finanças da casa');
    const viewer = await call('PATCH', `/v1/workspaces/${SHARED_WS}`, { body: { name: 'X' } });
    expect(viewer.status).toBe(403);
    const currency = await call('PATCH', ws(), { body: { name: 'X', currency: 'USD' } });
    expect(currency.status).toBe(400);
  });

  it('workspace de que não é membro: 404 WORKSPACE_NOT_FOUND', async () => {
    const res = await call('GET', `/v1/workspaces/${mockId('workspace', 9)}`);
    expect(res.json.error.code).toBe('WORKSPACE_NOT_FOUND');
  });
});

describe('fábricas e banco', () => {
  it('valores padrão dos exemplos do backend, sobrescrita parcial e ids únicos', () => {
    const a = makeTransaction();
    const b = makeTransaction({ amount_cents: 5000 });
    expect(a.id).not.toBe(b.id);
    expect(a).toMatchObject({ description: 'Jantar aniversário', amount_cents: 24000 });
    expect(b.my_amount_cents).toBe(5000);
    expect(makeAccount({ name: 'Nubank' })).toMatchObject({ name: 'Nubank', kind: 'credit_card' });
    expect(makeCycle({ status: 'open' }).status).toBe('open');
    expect(makePlan().status.current_number).toBe(6);
    expect(makeSettlement().amount_cents).toBe(20000);
  });

  it('reset() entre testes volta ao seed', () => {
    // O teste anterior apagou os ciclos e renomeou o workspace.
    expect(db.cycles).toHaveLength(3);
    expect(db.workspaces[0]?.name).toBe('Minhas finanças');
    expect(db.auth.signedIn).toBe(true);
  });
});
