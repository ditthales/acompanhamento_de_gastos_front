import 'fake-indexeddb/auto';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { ApiError } from '@/api/errors';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { clearSaved, setSavingEnabled } from '@/features/offline/storage';
import { clearAppStorage } from '@/lib/storage';
import { db } from '@/test/db';
import { makeTransaction, mockId } from '@/test/factories';
import { apiUrl, mockMe, wsUrl } from '@/test/handlers';
import { SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';
import { discard, hold, outcomeOf, put, reload, type OutboxItem } from '../lib/outbox';
import { createOutboxSync, sendAll } from '../lib/outbox-sync';
import type { CreateTransactionBody } from '../schemas';

const LIST = `/ciclos/${SEED.cycles.open}/lancamentos`;
const PANEL = `/ciclos/${SEED.cycles.open}`;

let stores: SessionStore[] = [];
let installed: boolean;
let online: boolean;

beforeEach(async () => {
  installed = true;
  online = true;
  await clearSaved();
  for (const item of await reload()) await discard(item.id);
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query) =>
      ({
        matches: installed && query === '(display-mode: standalone)',
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
      }) as unknown as MediaQueryList,
  );
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
});
afterEach(() => {
  stores.forEach((store) => store.stop());
  stores = [];
  server.events.removeAllListeners();
  clearAppStorage();
});

const pause = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));
function goOffline() {
  online = false;
  server.use(http.all(apiUrl('/v1/*'), () => HttpResponse.error()));
  act(() => void window.dispatchEvent(new Event('offline')));
}
function goOnline() {
  online = true;
  server.resetHandlers();
  act(() => void window.dispatchEvent(new Event('online')));
}
function openApp(path: string) {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  const store = createSessionStore({ createChannel: () => hub.channel() });
  stores.push(store);
  const view = render(<App sessionStore={store} queryClient={createQueryClient()} />);
  return { store, user: userEvent.setup(), ...view };
}
type App_ = ReturnType<typeof openApp>;
function close(app: App_) {
  app.unmount();
  app.store.stop();
}

const field = (dialog: HTMLElement, name: string) => within(dialog).getByRole('textbox', { name });
/** Abre o formulário, preenche e salva. */
async function add({ user }: App_, description: string, amount: string, button = 'Salvar') {
  if (!screen.queryByRole('dialog')) {
    await user.click(await screen.findByRole('button', { name: 'Novo lançamento' }));
  }
  const dialog = await screen.findByRole('dialog', { name: 'Novo lançamento' });
  await user.type(field(dialog, 'Descrição'), description);
  await user.type(field(dialog, 'Valor'), amount);
  await user.click(within(dialog).getByRole('button', { name: button }));
}
const recorded = (description: string) =>
  db.transactions.filter((tx) => tx.description === description);
const queue = async () => (await reload()).map((i) => i.body.description);

function body(description: string, extra: Partial<CreateTransactionBody> = {}) {
  return {
    type: 'expense' as const,
    description,
    amount_cents: 1_000,
    occurred_on: '2026-12-27',
    cycle_id: SEED.cycles.open,
    ...extra,
  };
}
/** Como se o servidor já o tivesse gravado. */
function record(sent: CreateTransactionBody, cycleId: string) {
  const { id, type, description, amount_cents, occurred_on } = sent;
  const tx = makeTransaction({
    id,
    type,
    description,
    amount_cents,
    occurred_on,
    cycle_id: cycleId,
  });
  db.transactions.push({ ...tx, workspace_id: SEED_WS });
}
let seq = 0;
function makeItem(description: string, extra: Partial<OutboxItem> = {}): OutboxItem {
  seq += 1;
  const id = extra.id ?? mockId('transaction', 9_000 + seq);
  return {
    id,
    user_id: mockMe.id,
    workspace_id: SEED_WS,
    created_at: seq,
    status: 'waiting',
    error: null,
    edited: false,
    ...extra,
    body: { ...body(description), ...extra.body, id },
  };
}

describe('O que fazer com cada resposta', () => {
  const answer = (status: number, code = 'X') => new ApiError({ status, code, message: '' });
  it.each([
    ['já gravado', answer(409, 'DUPLICATE_ID'), 'sent'],
    ['sem rede', answer(0, 'NETWORK'), 'later'],
    ['página de erro do proxy', answer(502, 'NETWORK'), 'later'],
    ['sessão vencida', answer(401, 'UNAUTHENTICATED'), 'later'],
    ['muitos pedidos', answer(429, 'RATE_LIMITED'), 'later'],
    ['erro do servidor', answer(500, 'INTERNAL'), 'later'],
    ['ciclo fechado', answer(409, 'CYCLE_CLOSED'), 'review'],
    ['conta arquivada', answer(422, 'INVALID_REFERENCE'), 'review'],
    ['sem permissão', answer(403, 'FORBIDDEN'), 'review'],
  ])('%s', (_, error, expected) => expect(outcomeOf(error)).toBe(expected));
});

describe('Lançar sem conexão (FE-157)', () => {
  it('três sem internet, fechar, abrir com ela: entram uma vez cada, na ordem', async () => {
    const first = openApp(LIST);
    await screen.findByRole('heading', { name: 'Lançamentos' });
    // As contas, as categorias e os ciclos precisam estar no aparelho.
    await pause(2_300);
    goOffline();
    expect(await screen.findByText('Sem conexão: dá para lançar')).toBeVisible();

    await add(first, 'Padaria', '12,50', 'Salvar e lançar outro');
    expect(await screen.findByText(/^Guardado neste aparelho/)).toBeVisible();
    await waitFor(() => expect(field(screen.getByRole('dialog'), 'Descrição')).toHaveValue(''));
    await add(first, 'Farmácia', '30', 'Salvar e lançar outro');
    await waitFor(() => expect(field(screen.getByRole('dialog'), 'Descrição')).toHaveValue(''));
    await add(first, 'Feira', '45');
    const section = await screen.findByRole('region', { name: 'Aguardando envio' });
    await waitFor(() => expect(within(section).getAllByRole('listitem')).toHaveLength(3));
    expect(section).toHaveTextContent('Fora dos totais até o envio.');
    expect(await axe(section)).toHaveNoViolations();
    close(first);
    // Fecha e abre ainda sem internet: continuam lá.
    const second = openApp(PANEL);
    expect(await screen.findByText('3 lançamentos aguardando envio')).toBeVisible();
    close(second);

    goOnline();
    openApp(LIST);
    expect(await screen.findByText('3 lançamentos enviados')).toBeVisible();
    const sent = db.transactions.filter((tx) =>
      ['Padaria', 'Farmácia', 'Feira'].includes(tx.description),
    );
    expect(sent.map((tx) => tx.description)).toEqual(['Padaria', 'Farmácia', 'Feira']);
    expect(await queue()).toEqual([]);
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Aguardando envio' })).not.toBeInTheDocument(),
    );
    expect(await screen.findByRole('link', { name: /Padaria/ })).toBeVisible();
  });

  it('a resposta se perde depois de gravar: não duplica', async () => {
    const app = openApp(LIST);
    await screen.findByRole('heading', { name: 'Lançamentos' });
    server.use(
      http.post(wsUrl('/transactions'), async ({ request }) => {
        const sent = (await request.json()) as CreateTransactionBody;
        record(sent, SEED.cycles.open);
        return HttpResponse.error();
      }),
    );
    await add(app, 'Quitanda', '10');
    await screen.findByRole('region', { name: 'Aguardando envio' });
    server.resetHandlers();
    await app.user.click(screen.getByRole('button', { name: 'Enviar agora' }));
    expect(await screen.findByText('Quitanda enviado')).toBeVisible();
    expect(recorded('Quitanda')).toHaveLength(1);
  });

  it('a recusa por regra continua no formulário, e nada vai para a fila', async () => {
    const app = openApp(`${LIST}?dialog=lancamento`);
    await screen.findByRole('dialog');
    server.use(
      http.post(wsUrl('/transactions'), () =>
        HttpResponse.json({ error: { code: 'CYCLE_CLOSED', message: '' } }, { status: 409 }),
      ),
    );
    await add(app, 'Cinema', '40');
    expect(await screen.findByText(/está fechado. Reabra para lançar nele/)).toBeVisible();
    expect(await queue()).toEqual([]);
  });

  it.each(['no navegador comum', 'com a opção desligada'])(
    '%s, a falha aparece como antes',
    async (where) => {
      if (where === 'no navegador comum') installed = false;
      else await setSavingEnabled(false);
      const app = openApp(`${LIST}?dialog=lancamento`);
      await screen.findByRole('dialog');
      server.use(http.post(wsUrl('/transactions'), () => HttpResponse.error()));
      await add(app, 'Cinema', '40');
      expect(await within(screen.getByRole('dialog')).findByRole('alert')).toBeVisible();
      expect(await queue()).toEqual([]);
    },
  );

  it('com regra de divisão, avisa que o servidor calcula no envio e manda só a regra', async () => {
    const app = openApp(LIST);
    await screen.findByRole('heading', { name: 'Lançamentos' });
    await pause(2_300);
    goOffline();
    await screen.findByText('Sem conexão: dá para lançar');
    await app.user.click(await screen.findByRole('button', { name: 'Novo lançamento' }));
    const dialog = await screen.findByRole('dialog');
    await app.user.type(field(dialog, 'Descrição'), 'Jantar');
    await app.user.type(field(dialog, 'Valor'), '100');
    await app.user.click(within(dialog).getByRole('button', { name: 'Dividir' }));
    await app.user.click(within(dialog).getByRole('radio', { name: 'Usar regra' }));
    await app.user.click(within(dialog).getByRole('combobox', { name: 'Regra' }));
    await app.user.click((await screen.findAllByRole('option'))[0]!);
    expect(await within(dialog).findByText(/calculado no envio/)).toBeVisible();
    // Os diálogos vizinhos precisam de conexão.
    expect(within(dialog).queryByRole('button', { name: 'É parcelado?' })).not.toBeInTheDocument();
    await app.user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(async () => expect(await queue()).toEqual(['Jantar']));
    const [item] = await reload();
    expect(item!.body.split_rule_id).toEqual(expect.any(String));
    expect(item!.body.shares).toBeUndefined();
  });

  it('"Desfazer" tira da fila', async () => {
    const app = openApp(LIST);
    await screen.findByRole('heading', { name: 'Lançamentos' });
    server.use(http.post(wsUrl('/transactions'), () => HttpResponse.error()));
    await add(app, 'Engano', '10');
    await app.user.click(await screen.findByRole('button', { name: 'Desfazer' }));
    await waitFor(async () => expect(await queue()).toEqual([]));
  });
});

describe('Recusado pelo servidor', () => {
  it('vira revisão com o motivo, não segura os outros, e o formulário abre preenchido', async () => {
    await put(
      makeItem('Do ciclo fechado', {
        body: body('Do ciclo fechado', {
          cycle_id: SEED.cycles.closed,
          amount_cents: 7_500,
          notes: 'com troco',
        }),
      }),
    );
    await put(makeItem('Do ciclo aberto'));
    const { user } = openApp(LIST);
    const section = await screen.findByRole('region', { name: 'Aguardando envio' });
    expect(await within(section).findByText('Precisa de revisão.')).toBeVisible();
    await waitFor(() => expect(recorded('Do ciclo aberto')).toHaveLength(1));

    await user.click(within(section).getByRole('link', { name: /Do ciclo fechado/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Lançamento aguardando envio' });
    expect(field(dialog, 'Descrição')).toHaveValue('Do ciclo fechado');
    expect(field(dialog, 'Valor')).toHaveValue('75,00');
    expect(field(dialog, 'Notas')).toHaveValue('com troco');
    expect(await within(dialog).findByText(/está fechado. Reabra para lançar nele/)).toBeVisible();
    await user.click(within(dialog).getByRole('combobox', { name: 'Ciclo' }));
    await user.click(await screen.findByRole('option', { name: 'dez-26-jan-27' }));
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(recorded('Do ciclo fechado')).toHaveLength(1));
    expect(await queue()).toEqual([]);
  });

  it('se já estava gravado quando o ciclo fechou, sai da fila', async () => {
    const item = makeItem('Já gravado');
    record(item.body, SEED.cycles.closed);
    server.use(
      http.post(wsUrl('/transactions'), () =>
        HttpResponse.json({ error: { code: 'CYCLE_CLOSED', message: '' } }, { status: 409 }),
      ),
    );
    await put(item);
    openApp(LIST);
    expect(await screen.findByText('Já gravado enviado')).toBeVisible();
    expect(await queue()).toEqual([]);
  });

  it('corrigido na fila depois de já ter sido gravado: a correção chega', async () => {
    const item = makeItem('Valor errado');
    record(item.body, SEED.cycles.open);
    await put({ ...item, edited: true, body: { ...item.body, description: 'Valor certo' } });
    openApp(LIST);
    await waitFor(() => expect(recorded('Valor certo')).toHaveLength(1));
    expect(recorded('Valor errado')).toHaveLength(0);
  });

  it('descartar tem "Desfazer"', async () => {
    await put(makeItem('Talvez', { status: 'review', error: null }));
    const { user } = openApp(LIST);
    await user.click(await screen.findByRole('button', { name: 'Descartar Talvez' }));
    await waitFor(async () => expect(await queue()).toEqual([]));
    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));
    await waitFor(async () => expect(await queue()).toEqual(['Talvez']));
  });
});

describe('Envio', () => {
  // Os casos abaixo não abrem o app: o token vem do teste.
  const posts: string[] = [];
  beforeEach(() => {
    posts.length = 0;
  });
  const answerWith = (respond: (description: string) => Response) =>
    server.use(
      http.post(wsUrl('/transactions'), async ({ request }) => {
        const { description } = (await request.json()) as CreateTransactionBody;
        posts.push(description);
        return respond(description);
      }),
    );

  it('servidor fora do ar: para no primeiro e espera cada vez mais, sem laço apertado', async () => {
    await put(makeItem('Um'));
    await put(makeItem('Dois'));
    answerWith(() => HttpResponse.error());
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const sync = createOutboxSync({ userId: mockMe.id, onResult: vi.fn() });
      await sync.run();
      expect(posts).toEqual(['Um']);
      await vi.advanceTimersByTimeAsync(29_000);
      expect(posts).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1_500);
      await vi.waitFor(() => expect(posts).toHaveLength(2));
      sync.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('respeita o `Retry-After`, mesmo se a pessoa voltar para o app', async () => {
    await put(makeItem('Um'));
    answerWith(() =>
      HttpResponse.json(
        { error: { code: 'RATE_LIMITED', message: '' } },
        { status: 429, headers: { 'Retry-After': '120' } },
      ),
    );
    const sync = createOutboxSync({ userId: mockMe.id, onResult: vi.fn() });
    await sync.run();
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('online'));
    await pause(50);
    expect(posts).toHaveLength(1);
    sync.stop();
  });

  it('o que está aberto para corrigir não vai, nem o de outra pessoa', async () => {
    const open = makeItem('Aberto');
    await put(open);
    await put(makeItem('De outra pessoa', { user_id: mockId('user', 77) }));
    await put(makeItem('Meu'));
    answerWith(() => HttpResponse.json({}, { status: 201 }));
    const release = hold(open.id);
    await sendAll(mockMe.id, () => true);
    release();
    expect(posts).toEqual(['Meu']);
    expect(await queue()).toEqual(['Aberto', 'De outra pessoa']);
  });

  it('com duas janelas, só uma envia', async () => {
    await put(makeItem('Um'));
    answerWith(() => HttpResponse.json({}, { status: 201 }));
    let busy = false;
    const locks = {
      request: async (_: string, __: LockOptions, task: (lock: object | null) => unknown) => {
        if (busy) return task(null);
        busy = true;
        try {
          return await task({});
        } finally {
          busy = false;
        }
      },
    };
    vi.stubGlobal('navigator', Object.create(navigator, { locks: { value: locks } }) as Navigator);
    const syncs = [1, 2].map(() => createOutboxSync({ userId: mockMe.id, onResult: vi.fn() }));
    await Promise.all(syncs.map((s) => s.run()));
    syncs.forEach((s) => s.stop());
    vi.unstubAllGlobals();
    expect(posts).toEqual(['Um']);
  });
});

describe('De quem é a fila', () => {
  it('outra pessoa que entra não vê nem envia; quem lançou, sim', async () => {
    await put(makeItem('Da Ana', { user_id: mockId('user', 77) }));
    openApp(LIST);
    await screen.findByRole('heading', { name: 'Lançamentos' });
    await pause(300);
    expect(screen.queryByRole('region', { name: 'Aguardando envio' })).not.toBeInTheDocument();
    expect(recorded('Da Ana')).toHaveLength(0);
    expect(await queue()).toEqual(['Da Ana']);
  });

  it('a sessão vencida não apaga a fila', async () => {
    await put(makeItem('Espera', { status: 'review' }));
    const { store } = openApp(LIST);
    await screen.findByRole('region', { name: 'Aguardando envio' });
    db.auth.signedIn = false;
    await act(() => store.refresh().catch(() => undefined));
    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeVisible();
    expect(await queue()).toEqual(['Espera']);
  });
});

describe('Sair com lançamentos na fila', () => {
  async function askToLeave() {
    server.use(http.post(wsUrl('/transactions'), () => HttpResponse.error()));
    await put(makeItem('Um'));
    await put(makeItem('Dois'));
    const app = openApp(LIST);
    await screen.findByRole('region', { name: 'Aguardando envio' });
    await app.user.click(screen.getByRole('button', { name: /^Conta de/ }));
    await app.user.click(await screen.findByRole('menuitem', { name: 'Sair' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sair sem enviar?' });
    expect(dialog).toHaveTextContent('2 lançamentos ainda não foram enviados e serão perdidos.');
    return { ...app, dialog };
  }

  it('avisa, e "Cancelar" não sai', async () => {
    const { user, dialog, store } = await askToLeave();
    // eslint-disable-next-line testing-library/no-node-access -- o cabeçalho do Modal, sozinho, confunde o axe
    expect(await axe(dialog.querySelector('.mantine-Modal-body')!)).toHaveNoViolations();
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(store.getState().status).toBe('authenticated');
    expect(await queue()).toHaveLength(2);
  });

  it('"Sair mesmo assim" apaga a fila', async () => {
    const { user, dialog } = await askToLeave();
    await user.click(within(dialog).getByRole('button', { name: 'Sair mesmo assim' }));
    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeVisible();
    expect(await queue()).toEqual([]);
  });

  it('"Enviar agora" envia e sai; se não der, diz', async () => {
    const { user, dialog } = await askToLeave();
    const send = within(dialog).getByRole('button', { name: 'Enviar agora' });
    await user.click(send);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/Não deu para enviar tudo/);
    server.resetHandlers();
    await user.click(send);
    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeVisible();
    expect(recorded('Um')).toHaveLength(1);
    expect(recorded('Dois')).toHaveLength(1);
  });
});
