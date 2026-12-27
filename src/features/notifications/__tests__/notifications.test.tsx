import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { ptBR } from '@/i18n/pt-BR';
import { clearAppStorage, readPreference, writePreference } from '@/lib/storage';
import { db } from '@/test/db';
import { mockId } from '@/test/factories';
import { apiUrl, mockMe } from '@/test/handlers';
import { SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

/** O navegador, com uma permissão e um registro de cada vez. */
class FakeSubscription {
  constructor(
    readonly endpoint: string,
    private readonly manager: FakePush,
  ) {}
  toJSON = () => ({ endpoint: this.endpoint, keys: { p256dh: 'p', auth: 'a' } });
  unsubscribe = () => {
    this.manager.current = null;
    return Promise.resolve(true);
  };
}
class FakePush {
  current: FakeSubscription | null = null;
  count = 0;
  /** Registrado com outra chave do servidor. */
  staleKey = false;
  getSubscription = () => Promise.resolve(this.current);
  subscribe = vi.fn<(options: PushSubscriptionOptionsInit) => Promise<FakeSubscription>>(() => {
    if (this.current && this.staleKey) {
      this.staleKey = false;
      return Promise.reject(new DOMException('x', 'InvalidStateError'));
    }
    this.current ??= new FakeSubscription(`https://push.exemplo/${++this.count}`, this);
    return Promise.resolve(this.current);
  });
}

let push: FakePush;
let container: EventTarget;
let permission: NotificationPermission;
let answer: NotificationPermission;
const request = vi.fn(() => {
  permission = answer;
  return Promise.resolve(answer);
});
let stores: SessionStore[] = [];

function installBrowser({ supported = true } = {}) {
  push = new FakePush();
  const registration = { pushManager: push };
  container = Object.assign(new EventTarget(), {
    ready: Promise.resolve(registration),
    getRegistration: () => Promise.resolve(registration),
    register: () => Promise.reject(new Error('só no teste')),
  });
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: container });
  if (!supported) return;
  vi.stubGlobal('PushManager', class {});
  vi.stubGlobal(
    'Notification',
    class {
      static get permission() {
        return permission;
      }
      static requestPermission = request;
    },
  );
}

beforeEach(() => {
  permission = 'default';
  answer = 'granted';
  request.mockClear();
  installBrowser();
});
afterEach(() => {
  stores.forEach((store) => store.stop());
  stores = [];
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'serviceWorker');
  clearAppStorage();
});

function openApp(path = '/configuracoes') {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  const store = createSessionStore({ createChannel: () => hub.channel() });
  stores.push(store);
  const view = render(<App sessionStore={store} queryClient={createQueryClient()} />);
  return { store, user: userEvent.setup(), ...view };
}
const section = () => screen.findByRole('region', { name: 'Notificações' });
const device = async () =>
  within(await section()).getByRole('switch', { name: 'Receber neste aparelho' });
/** Como se a pessoa já as tivesse ligado neste aparelho. */
function alreadyOn(userId = mockMe.id) {
  permission = 'granted';
  push.current = new FakeSubscription('https://push.exemplo/antigo', push);
  db.push.devices['https://push.exemplo/antigo'] = userId;
  writePreference('push-device', userId);
}

describe('Configurações › Notificações (FE-158)', () => {
  it('liga no toque, manda o teste, e desligar só mexe neste aparelho', async () => {
    db.push.devices['https://push.exemplo/outro'] = mockMe.id;
    const { user } = openApp();
    const toggle = await device();
    expect(toggle).not.toBeChecked();
    expect(request).not.toHaveBeenCalled();

    await user.click(toggle);
    await waitFor(async () => expect(await device()).toBeChecked());
    expect(db.push.devices).toHaveProperty(['https://push.exemplo/1'], mockMe.id);
    const options = push.subscribe.mock.calls[0]![0];
    expect(options.userVisibleOnly).toBe(true);
    expect((options.applicationServerKey as Uint8Array).length).toBe(65);

    await user.click(within(await section()).getByRole('button', { name: 'Mandar um teste' }));
    expect(await screen.findByText(/O teste está a caminho/)).toBeVisible();
    expect(db.push.tests).toEqual(['https://push.exemplo/1']);
    expect(await axe(await section())).toHaveNoViolations();

    await user.click(await device());
    await waitFor(async () => expect(await device()).not.toBeChecked());
    await waitFor(() =>
      expect(Object.keys(db.push.devices)).toEqual(['https://push.exemplo/outro']),
    );
    expect(push.current).toBeNull();
  });

  it('se o servidor não registra, continua desligado, com o motivo', async () => {
    server.use(http.put(apiUrl('/v1/me/push/subscription'), () => HttpResponse.error()));
    const { user } = openApp();
    await user.click(await device());
    expect(await screen.findByText(ptBR.apiErrors.codes.NETWORK)).toBeVisible();
    expect(await device()).not.toBeChecked();
    expect(push.current).toBeNull();
  });

  it('as preferências salvam na hora, e a que falha volta, com aviso', async () => {
    alreadyOn();
    const { user } = openApp();
    const names = await screen.findByRole('switch', { name: 'Mostrar nomes e valores' });
    expect(names).toHaveAccessibleDescription('Aparece também com a tela bloqueada.');
    await user.click(names);
    await waitFor(() => expect(db.push.preferences.show_details).toBe(true));
    await user.click(screen.getByRole('combobox', { name: 'Horário' }));
    await user.click(await screen.findByRole('option', { name: '20h' }));
    await waitFor(() => expect(db.push.preferences.hour).toBe(20));

    server.use(http.patch(apiUrl('/v1/me/notification-preferences'), () => HttpResponse.error()));
    const income = screen.getByRole('switch', { name: 'Incluir o que tenho a receber' });
    await user.click(income);
    expect(await screen.findByText('A mudança não foi salva')).toBeVisible();
    await waitFor(() => expect(income).toBeChecked());
  });

  it('negada antes: diz onde religar e não pede de novo', async () => {
    permission = 'denied';
    openApp();
    const toggle = await device();
    expect(toggle).toBeDisabled();
    expect(toggle).toHaveAccessibleDescription(/Estão bloqueadas no navegador/);
  });

  it('iPhone fora do app instalado: leva à instalação', async () => {
    vi.unstubAllGlobals();
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('iPhone Safari/605');
    openApp();
    const region = await section();
    expect(region).toHaveTextContent('primeiro ponha o app na tela inicial');
    expect(within(region).getByRole('link', { name: 'Ver como' })).toHaveAttribute(
      'href',
      '/configuracoes#app-no-celular',
    );
  });

  it.each(['navegador sem suporte', 'servidor sem as chaves', 'conta de demonstração'])(
    '%s: a seção não aparece',
    async (situation) => {
      if (situation === 'navegador sem suporte') vi.unstubAllGlobals();
      if (situation === 'servidor sem as chaves') db.push.enabled = false;
      if (situation === 'conta de demonstração') db.users[0]!.is_demo = true;
      openApp();
      await screen.findByRole('region', { name: 'App no celular' });
      await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
      expect(screen.queryByRole('region', { name: 'Notificações' })).not.toBeInTheDocument();
    },
  );
});

describe('Convite no checklist', () => {
  const PANEL = `/ciclos/${SEED.cycles.open}`;
  it('liga dali mesmo, e some', async () => {
    const { user } = openApp(PANEL);
    await user.click(await screen.findByRole('button', { name: 'Quero' }));
    expect(await screen.findByText('Notificações ligadas neste aparelho')).toBeVisible();
    expect(screen.queryByText('Quer ser avisado no dia do vencimento?')).not.toBeInTheDocument();
  });

  it('dispensado, não volta', async () => {
    const first = openApp(PANEL);
    await first.user.click(await screen.findByRole('button', { name: 'Agora não' }));
    first.unmount();
    first.store.stop();
    openApp(PANEL);
    await screen.findByRole('list', { name: 'Despesas' });
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
    expect(screen.queryByRole('button', { name: 'Quero' })).not.toBeInTheDocument();
    expect(request).not.toHaveBeenCalled();
  });
});

describe('O aparelho e a sessão', () => {
  it('ao abrir, registra de novo sem perguntar, mesmo com o endereço perdido', async () => {
    alreadyOn();
    push.current = null;
    openApp();
    await waitFor(() =>
      expect(db.push.devices).toHaveProperty(['https://push.exemplo/1'], mockMe.id),
    );
    expect(request).not.toHaveBeenCalled();
  });

  it('com a chave do servidor trocada, troca o registro', async () => {
    alreadyOn();
    push.staleKey = true;
    openApp();
    await waitFor(() =>
      expect(db.push.devices).toHaveProperty(['https://push.exemplo/1'], mockMe.id),
    );
  });

  it('sair cancela o aparelho', async () => {
    alreadyOn();
    const { store } = openApp();
    await waitFor(async () => expect(await device()).toBeChecked());
    await act(() => store.logout());
    expect(push.current).toBeNull();
    expect(readPreference('push-device')).toBeNull();
  });

  it('a sessão de um venceu e outro entrou: o registro do primeiro sai', async () => {
    alreadyOn(mockId('user', 77));
    openApp();
    await waitFor(() => expect(push.current).toBeNull());
    expect(await device()).not.toBeChecked();
  });
});

describe('Toque na notificação', () => {
  const tap = (url: string) =>
    act(() => {
      container.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'OPEN_URL', url: new URL(url, window.location.origin).href },
        }),
      );
    });

  it('abre o ciclo na janela já aberta', async () => {
    openApp('/pessoas');
    await screen.findByRole('heading', { name: 'Pessoas' });
    tap(`/ciclos/${SEED.cycles.open}?espaco=${SEED_WS}`);
    await screen.findByRole('region', { name: 'Checklist' });
    expect(window.location.pathname).toBe(`/ciclos/${SEED.cycles.open}`);
    expect(window.location.search).toBe('');
  });

  it('com um formulário aberto, não sai dele', async () => {
    openApp('/pessoas?dialog=lancamento');
    await screen.findByRole('dialog');
    tap(`/ciclos/${SEED.cycles.open}`);
    expect(window.location.pathname).toBe('/pessoas');
  });

  it('de outro espaço, troca antes, também ao abrir direto pelo endereço', async () => {
    const other = db.workspaces.find((w) => w.id !== SEED_WS)!;
    const { store } = openApp(`/pessoas?espaco=${other.id}`);
    await waitFor(() => expect(store.getState().workspaceId).toBe(other.id));
    await waitFor(() => expect(window.location.pathname).toBe('/pessoas'));
    expect(window.location.search).toBe('');
  });
});
