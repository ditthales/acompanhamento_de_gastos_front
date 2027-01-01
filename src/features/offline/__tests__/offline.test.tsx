import 'fake-indexeddb/auto';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createStore, entries } from 'idb-keyval';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { apiUrl, MOCK_ACCESS_TOKEN, mockMe } from '@/test/handlers';
import { db } from '@/test/db';
import { SEED } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';
import { clearSaved } from '../storage';

const CYCLE = `/ciclos/${SEED.cycles.open}`;
const idb = createStore('tudo-acertado', 'saved');
const saved = () => entries<string, unknown>(idb);

let stores: SessionStore[] = [];
let installed: boolean;
let online: boolean;

beforeEach(async () => {
  installed = true;
  online = true;
  await clearSaved();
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
  vi.useRealTimers();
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

/** Abre o app do zero, como quem toca no ícone. */
function openApp(path = '/') {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  const store = createSessionStore({ createChannel: () => hub.channel() });
  stores.push(store);
  const client = createQueryClient();
  const view = render(<App sessionStore={store} queryClient={client} />);
  return { store, client, user: userEvent.setup(), ...view };
}
async function summaryText() {
  const region = await screen.findByRole('region', { name: 'Resumo do mês' });
  await waitFor(() => expect(region).toHaveTextContent(/Saldo projetado.*\d/));
  return region.textContent;
}
/** Como trocar de app no celular: o que falta gravar é gravado na hora. */
function hideApp() {
  const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  hidden.mockRestore();
}
/**
 * Vê o painel com internet, espera gravar e fecha o app. Devolve o resumo que estava na tela. Com `wait`,
 * a gravação é a que o app faz sozinho enquanto está aberto, no tempo real dela.
 */
async function visitOnline({ wait = false } = {}) {
  const app = openApp(CYCLE);
  const text = await summaryText();
  if (wait) {
    await pause(2_300);
  } else {
    await waitFor(() => expect(app.client.isFetching()).toBe(0));
    hideApp();
  }
  await waitFor(async () => expect(await saved()).toHaveLength(2));
  app.unmount();
  app.store.stop();
  return text;
}

describe('Consultar sem conexão (FE-156)', () => {
  it('fechar e abrir sem internet mostra os mesmos números, com a hora, só para consultar', async () => {
    const before = await visitOnline({ wait: true });
    goOffline();
    openApp();
    expect(await summaryText()).toBe(before);
    expect(screen.getByRole('alert')).toHaveTextContent(
      /^Sem conexão: dá para lançarDados de hoje, \d{2}:\d{2}$/,
    );
    const checklist = screen.getByRole('region', { name: 'Checklist' });
    within(checklist)
      .getAllByRole('checkbox')
      .forEach((box) => expect(box).toBeDisabled());
    expect(await axe(document.body)).toHaveNoViolations();
  });

  it('a internet volta: renova a sessão, atualiza e libera, sem recarregar', async () => {
    await visitOnline();
    goOffline();
    const { store } = openApp();
    await summaryText();
    db.cycles.find((c) => c.id === SEED.cycles.open)!.label = 'ciclo renomeado';

    goOnline();
    expect(await screen.findByRole('heading', { name: 'ciclo renomeado' })).toBeVisible();
    await waitFor(() => expect(store.getState().user?.email).toBe(mockMe.email));
    expect(store.getState().serverDown).toBeUndefined();
    expect(screen.queryByText(/^Sem conexão/)).not.toBeInTheDocument();
  });

  it('servidor que demora: abre pelos dados guardados e segue quando ele responde', async () => {
    await visitOnline();
    let respond!: () => void;
    const waiting = new Promise<void>((resolve) => (respond = resolve));
    server.use(
      http.post(apiUrl('/v1/auth/refresh'), async () => {
        await waiting;
        return HttpResponse.json({ access_token: MOCK_ACCESS_TOKEN, expires_in: 900 });
      }),
    );
    const { store } = openApp();
    const banner = await screen.findByText('Servidor fora do ar: dá para lançar');
    expect(banner).toBeVisible();
    respond();
    await waitFor(() => expect(store.getState().user?.email).toBe(mockMe.email));
    expect(store.getState().serverDown).toBeUndefined();
  });

  it('tela que nunca foi aberta diz que não está guardada', async () => {
    await visitOnline();
    goOffline();
    openApp('/cadastros/recorrentes');
    expect(await screen.findByText(/isto ainda não foi guardado neste aparelho/)).toBeVisible();
  });

  it('perder a internet com um formulário aberto não fecha o formulário', async () => {
    const { user } = openApp(`${CYCLE}?dialog=lancamento`);
    const dialog = await screen.findByRole('dialog');
    const field = await within(dialog).findByRole('textbox', { name: 'Descrição' });
    await user.type(field, 'Feira');
    goOffline();
    expect(await screen.findByText(/O que você digitou continua aqui/)).toBeInTheDocument();
    await pause(1_200);
    expect(within(dialog).getByRole('textbox', { name: 'Descrição' })).toHaveValue('Feira');
  });

  it('guarda respostas de leitura e o mínimo da sessão: nem token, nem e-mail', async () => {
    await visitOnline();
    const text = JSON.stringify(await saved());
    expect(text).toContain('summary');
    expect(text).not.toContain(MOCK_ACCESS_TOKEN);
    expect(text).not.toContain(mockMe.email);
  });

  it('no navegador comum, nada fica guardado', async () => {
    installed = false;
    openApp(CYCLE);
    await summaryText();
    await pause(1_300);
    expect(await saved()).toEqual([]);
  });

  it('mais de 7 dias depois, não mostra', async () => {
    await visitOnline();
    goOffline();
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 7 * 24 * 3_600_000 + 1 });
    openApp();
    expect(await screen.findByRole('heading', { name: 'Você está sem internet' })).toBeVisible();
  });
});

describe('Apaga tudo (FE-156)', () => {
  const nothingLeft = () => waitFor(async () => expect(await saved()).toEqual([]));

  it('ao sair, mesmo sem internet, e abrir de novo pede para entrar', async () => {
    await visitOnline();
    goOffline();
    const app = openApp();
    await summaryText();
    await act(() => app.store.logout());
    await nothingLeft();
    app.unmount();
    app.store.stop();

    openApp();
    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeVisible();
  });

  it('quando o servidor recusa a sessão', async () => {
    await visitOnline();
    goOffline();
    openApp();
    await summaryText();
    db.auth.signedIn = false;
    goOnline();
    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeVisible();
    await nothingLeft();
  });

  it('ao excluir a conta', async () => {
    await visitOnline();
    const { store } = openApp();
    await summaryText();
    act(() => store.forget());
    await nothingLeft();
  });

  it('quando a sessão do aparelho é de outra pessoa', async () => {
    await visitOnline();
    goOffline();
    const { store } = openApp();
    await summaryText();
    online = true;
    server.resetHandlers();
    const other = { ...mockMe, id: '00000000-0000-4000-8000-0000000000ff', display_name: 'Bia' };
    server.use(http.get(apiUrl('/v1/me'), () => HttpResponse.json(other)));
    act(() => void window.dispatchEvent(new Event('online')));
    await waitFor(() => expect(store.getState().user?.display_name).toBe('Bia'));
    await waitFor(async () =>
      expect((await saved()).filter(([key]) => key.includes(mockMe.id))).toEqual([]),
    );
  });

  it('em "Apagar agora", e ao desligar a opção, que também para de guardar', async () => {
    await visitOnline();
    const { user } = openApp('/configuracoes');
    const option = await screen.findByRole('switch', { name: 'Guardar dados neste aparelho' });
    expect(option).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Apagar agora' }));
    expect(await screen.findByText(/dados guardados neste aparelho foram apagados/)).toBeVisible();

    await user.click(option);
    expect(screen.queryByRole('button', { name: 'Apagar agora' })).not.toBeInTheDocument();
    await nothingLeft();
    await pause(1_300);
    expect(await saved()).toEqual([]);
  });
});
