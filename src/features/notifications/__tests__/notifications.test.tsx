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
import { makeTransaction, mockId } from '@/test/factories';
import { apiUrl, mockMe } from '@/test/handlers';
import { wsUrl } from '@/test/handlers/shared';
import { todayIn } from '@/lib/dates';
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
  Reflect.deleteProperty(navigator, 'setAppBadge');
  Reflect.deleteProperty(navigator, 'clearAppBadge');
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
  db.push.devices['https://push.exemplo/antigo'] = [userId];
  writePreference('push-device', userId);
}

describe('Configurações › Notificações (FE-158)', () => {
  it('liga no toque, manda o teste, e desligar só mexe neste aparelho', async () => {
    db.push.devices['https://push.exemplo/outro'] = [mockMe.id];
    const { user } = openApp();
    const toggle = await device();
    expect(toggle).not.toBeChecked();
    expect(request).not.toHaveBeenCalled();

    await user.click(toggle);
    await waitFor(async () => expect(await device()).toBeChecked());
    expect(db.push.devices).toHaveProperty(['https://push.exemplo/1'], [mockMe.id]);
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
      expect(db.push.devices).toHaveProperty(['https://push.exemplo/1'], [mockMe.id]),
    );
    expect(request).not.toHaveBeenCalled();
  });

  it('com a chave do servidor trocada, troca o registro', async () => {
    alreadyOn();
    push.staleKey = true;
    openApp();
    await waitFor(() =>
      expect(db.push.devices).toHaveProperty(['https://push.exemplo/1'], [mockMe.id]),
    );
  });

  it('sair cancela o aparelho', async () => {
    alreadyOn();
    const { store } = openApp();
    await waitFor(async () => expect(await device()).toBeChecked());
    await act(() => store.logout());
    expect(push.current).toBeNull();
    expect(readPreference('push-device')).toBeNull();
    expect(readPreference('push-devices')).toBeNull();
  });

  it('a sessão de um venceu e outro entrou: o registro do primeiro sai', async () => {
    alreadyOn(mockId('user', 77));
    openApp();
    await waitFor(() => expect(push.current).toBeNull());
    expect(await device()).not.toBeChecked();
  });
});

describe('Várias contas (FE-174)', () => {
  const ana = mockMe.id;
  const bia = mockId('user', 2);
  const ENDPOINT = 'https://push.exemplo/antigo';
  beforeEach(() => {
    db.auth.others = [bia];
    alreadyOn(ana);
  });
  const deviceOf = async (name: string) =>
    within(await section()).findByRole('switch', {
      name: `Avisar neste aparelho sobre a conta de ${name}`,
    });
  const goTo = (store: SessionStore, id: string) =>
    act(async () => {
      await store.switchAccount(id);
    });

  it('trocar e voltar mantém as da Ana, sem pedir de novo; cada uma liga as suas', async () => {
    const { store, user } = openApp();
    await waitFor(async () => expect(await deviceOf('Ana')).toBeChecked());

    await goTo(store, bia);
    expect(await deviceOf('Bia')).not.toBeChecked();
    expect(push.current).not.toBeNull();
    await user.click(await deviceOf('Bia'));
    await waitFor(async () => expect(await deviceOf('Bia')).toBeChecked());
    expect(db.push.devices[ENDPOINT]).toEqual([ana, bia]);
    expect(await axe(await section())).toHaveNoViolations();

    // Desligar as da Bia não mexe nas da Ana.
    await user.click(await deviceOf('Bia'));
    await waitFor(async () => expect(await deviceOf('Bia')).not.toBeChecked());
    expect(db.push.devices[ENDPOINT]).toEqual([ana]);
    expect(push.current).not.toBeNull();

    await goTo(store, ana);
    await waitFor(async () => expect(await deviceOf('Ana')).toBeChecked());
  });

  it('sem resposta ao desligar, com outra conta usando o aparelho: avisa e continua ligada', async () => {
    writePreference('push-devices', [ana, bia]);
    const { user } = openApp();
    await waitFor(async () => expect(await deviceOf('Ana')).toBeChecked());
    server.use(http.delete(apiUrl('/v1/me/push/subscription'), () => HttpResponse.error()));
    await user.click(await deviceOf('Ana'));
    expect(await screen.findByRole('alert')).toBeVisible();
    await waitFor(async () => expect(await deviceOf('Ana')).toBeChecked());
    expect(readPreference('push-devices')).toEqual([ana, bia]);
  });

  it('sair de uma mantém as da outra; sair das duas cancela o registro', async () => {
    writePreference('push-devices', [ana, bia]);
    const { store } = openApp();
    await waitFor(async () => expect(await deviceOf('Ana')).toBeChecked());
    await act(() => store.logout());
    expect(push.current).not.toBeNull();
    expect(readPreference('push-devices')).toEqual([bia]);
    await goTo(store, bia);
    await act(() => store.logout());
    expect(push.current).toBeNull();
  });

  it('sair de todas as contas cancela o registro', async () => {
    writePreference('push-devices', [ana, bia]);
    const { store } = openApp();
    await waitFor(async () => expect(await deviceOf('Ana')).toBeChecked());
    await act(() => store.logout({ allAccounts: true }));
    expect(push.current).toBeNull();
    expect(readPreference('push-devices')).toBeNull();
  });

  it('quem ligou e perdeu a sessão sai da lista; sem resposta do servidor, ninguém sai', async () => {
    writePreference('push-devices', [ana, bia]);
    server.use(http.get(apiUrl('/v1/auth/accounts'), () => HttpResponse.error()));
    const first = openApp();
    await waitFor(async () => expect(await device()).toBeChecked());
    expect(readPreference('push-devices')).toEqual([ana, bia]);
    first.unmount();
    first.store.stop();

    server.resetHandlers();
    db.auth.others = [];
    openApp();
    await waitFor(() => expect(readPreference('push-devices')).toEqual([ana]));
    expect(push.current).not.toBeNull();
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

  it('de outra conta, troca antes e termina no mesmo endereço, com o espaço (FE-174)', async () => {
    const bia = mockId('user', 2);
    db.auth.others = [bia];
    const hers = db.workspaces.find((w) => w.id !== SEED_WS)!;
    const { store } = openApp('/configuracoes');
    await screen.findByRole('region', { name: 'App no celular' });
    tap(`/pessoas?espaco=${hers.id}&conta=${bia}`);
    await waitFor(() => expect(store.getState().user?.id).toBe(bia));
    await waitFor(() => expect(store.getState().workspaceId).toBe(hers.id));
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(window.location.pathname).toBe('/pessoas');
  });

  it('da conta aberta, só segue', async () => {
    const { store } = openApp(`/pessoas?espaco=${SEED_WS}&conta=${mockMe.id}`);
    await screen.findByRole('heading', { name: 'Pessoas' });
    expect(window.location.search).toBe('');
    expect(store.getState().user?.id).toBe(mockMe.id);
  });

  it('com o app fechado e ninguém escolhido, abre a conta do aviso', async () => {
    const bia = mockId('user', 2);
    db.auth.others = [bia];
    writePreference('account', '');
    const { store } = openApp(`/configuracoes?conta=${bia}`);
    await waitFor(() => expect(store.getState().user?.id).toBe(bia));
    await waitFor(() => expect(window.location.pathname).toBe('/configuracoes'));
  });

  it('de uma conta que já saiu daqui: avisa e abre o início', async () => {
    const { store } = openApp(`/pessoas?conta=${mockId('user', 2)}`);
    expect(
      await screen.findByText('A conta desse aviso não está mais neste aparelho.'),
    ).toBeVisible();
    await screen.findByRole('region', { name: 'Checklist' });
    expect(store.getState().user?.id).toBe(mockMe.id);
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

describe('Número no ícone (FE-159)', () => {
  const PANEL = `/ciclos/${SEED.cycles.open}`;
  /** O número que o ícone mostra. */
  let icon: number | null;
  beforeEach(() => {
    icon = null;
    const set = (n: number) => {
      icon = n;
      return Promise.resolve();
    };
    Object.assign(navigator, { setAppBadge: set, clearAppBadge: () => set(0) });
    alreadyOn();
  });

  /** Deixa pendentes, com vencimento hoje ou antes, só uma despesa e uma receita. */
  function twoDue() {
    const cycle = SEED.cycles.open;
    const today = todayIn(db.users[0]!.timezone);
    db.transactions = db.transactions.filter((t) => t.workspace_id !== SEED_WS);
    db.statements = db.statements.filter((s) => s.workspace_id !== SEED_WS);
    db.settlements = [];
    db.carryovers = [];
    const common = { workspace_id: SEED_WS, cycle_id: cycle, is_settled: false, account_id: null };
    db.transactions.push(
      { ...makeTransaction(), ...common, description: 'Aluguel', due_date: today },
      {
        ...makeTransaction(),
        ...common,
        type: 'income',
        description: 'Freela',
        due_date: '2020-01-10',
      },
      { ...makeTransaction(), ...common, description: 'Mais tarde', due_date: '2099-01-01' },
    );
  }
  const notice = () => screen.findByRole('list', { name: 'O que vence' });

  it('o ícone, a linha do painel e o checklist filtrado mostram a mesma quantidade', async () => {
    twoDue();
    const { user, container: page } = openApp(PANEL);
    await user.click(
      within(await notice()).getByRole('link', { name: '2 contas para hoje ou atrasadas' }),
    );
    await waitFor(() => expect(icon).toBe(2));
    const checklist = within(screen.getByRole('region', { name: 'Checklist' }));
    await waitFor(() => expect(checklist.getAllByRole('listitem')).toHaveLength(2));
    expect(checklist.getByText('Só o que vence hoje ou está atrasado')).toBeVisible();
    expect(checklist.queryByText('Mais tarde')).not.toBeInTheDocument();
    expect(await axe(page)).toHaveNoViolations();

    await user.click(checklist.getByRole('button', { name: 'Mostrar tudo' }));
    expect(await checklist.findByText('Mais tarde')).toBeVisible();
    expect(window.location.search).toBe('');
  });

  it('pagar muda na hora, e pagar a última apaga o número e a linha; desfazer traz de volta', async () => {
    twoDue();
    const { user } = openApp(`${PANEL}?vencidas=1`);
    await user.click(await screen.findByRole('checkbox', { name: 'Marcar Aluguel como pago' }));
    await waitFor(() => expect(icon).toBe(1));
    expect(await screen.findByText('1 conta para hoje ou atrasada')).toBeVisible();
    await user.click(screen.getByRole('checkbox', { name: 'Marcar Freela como recebido' }));
    await waitFor(() => expect(icon).toBe(0));
    await waitFor(() =>
      expect(screen.queryByRole('list', { name: 'O que vence' })).not.toBeInTheDocument(),
    );
    expect(screen.getAllByText('Nada para hoje nem atrasado.')).toHaveLength(2);
    await user.click(screen.getAllByRole('button', { name: 'Desfazer' }).at(-1)!);
    await waitFor(() => expect(icon).toBe(1));
  });

  it('sem incluir o que tenho a receber, as receitas saem do número', async () => {
    twoDue();
    const { user } = openApp();
    await waitFor(() => expect(icon).toBe(2));
    await user.click(await screen.findByRole('switch', { name: 'Incluir o que tenho a receber' }));
    await waitFor(() => expect(icon).toBe(1));
  });

  it('soma os outros espaços, e a linha diz de onde é', async () => {
    twoDue();
    const other = db.workspaces.find((w) => w.id !== SEED_WS)!;
    const cycle = { ...db.cycles.find((c) => c.id === SEED.cycles.open)! };
    db.cycles.push({ ...cycle, id: mockId('cycle', 900), workspace_id: other.id });
    db.transactions.push({
      ...makeTransaction(),
      workspace_id: other.id,
      cycle_id: mockId('cycle', 900),
      is_settled: false,
      account_id: null,
      due_date: '2020-01-10',
    });
    openApp(PANEL);
    await waitFor(() => expect(icon).toBe(3));
    expect(
      within(await notice()).getByRole('link', {
        name: `1 conta para hoje ou atrasada em ${other.name}`,
      }),
    ).toHaveAttribute('href', `/ciclos/${mockId('cycle', 900)}?espaco=${other.id}`);
  });

  it('o que está em outro ciclo tem a própria linha', async () => {
    twoDue();
    const planned = db.cycles.find((c) => c.workspace_id === SEED_WS && c.status === 'planned')!;
    db.transactions.at(-3)!.cycle_id = planned.id;
    openApp(PANEL);
    await waitFor(async () =>
      expect(
        within(await notice())
          .getAllByRole('link')
          .map((l) => l.textContent),
      ).toEqual([
        '1 conta para hoje ou atrasada',
        `1 conta para hoje ou atrasada em ${planned.label}`,
      ]),
    );
  });

  it('desligar a opção apaga o número, e ligar o traz de volta', async () => {
    twoDue();
    const { user } = openApp();
    await waitFor(() => expect(icon).toBe(2));
    const option = within(await section()).getByRole('switch', { name: 'Número no ícone' });
    expect(option).toBeChecked();
    await user.click(option);
    await waitFor(() => expect(icon).toBe(0));
    await user.click(option);
    await waitFor(() => expect(icon).toBe(2));
  });

  it('sair apaga o número', async () => {
    twoDue();
    const { store } = openApp();
    await waitFor(() => expect(icon).toBe(2));
    await act(() => store.logout());
    await waitFor(() => expect(icon).toBe(0));
  });

  it('sem resposta do servidor, o número fica como estava, e o checklist mostra tudo', async () => {
    twoDue();
    server.use(http.get(wsUrl('/due-items'), () => HttpResponse.error()));
    openApp(`${PANEL}?vencidas=1`);
    expect(await screen.findByText('Mais tarde', undefined, { timeout: 5_000 })).toBeVisible();
    expect(icon).toBeNull();
  });

  it('aparelho sem suporte: a opção não aparece', async () => {
    Reflect.deleteProperty(navigator, 'setAppBadge');
    openApp();
    await waitFor(async () => expect(await device()).toBeChecked());
    expect(screen.queryByRole('switch', { name: 'Número no ícone' })).not.toBeInTheDocument();
  });
});
