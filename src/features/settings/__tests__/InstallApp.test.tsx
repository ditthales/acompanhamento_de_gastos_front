import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { MantineProvider } from '@mantine/core';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { watchInstall } from '@/lib/install';
import { addDays, todayIn } from '@/lib/dates';
import { readPreference, writePreference } from '@/lib/storage';
import { SEED } from '@/test/seed';
import { createChannelHub } from '@/test/session';
import { InstallApp } from '../components/InstallApp';

const UA = {
  iphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
  instagramIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22H31 Instagram 400.0',
  webviewAndroid:
    'Mozilla/5.0 (Linux; Android 16; Pixel 9; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/143.0 Mobile Safari/537.36',
  firefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0',
};
const asBrowser = (userAgent: string, maxTouchPoints = 0) => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);
  Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: maxTouchPoints });
};
/** `matches`: as consultas de mídia que valem neste aparelho. */
const withMedia = (...matches: string[]) =>
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query) =>
      ({
        matches: matches.includes(query),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
      }) as unknown as MediaQueryList,
  );
const TOUCH = '(pointer: coarse)';
const STANDALONE = '(display-mode: standalone)';

let stopWatching: () => void;
const onAdded = vi.fn();
beforeEach(() => {
  onAdded.mockClear();
  withMedia();
  stopWatching = watchInstall(onAdded);
});
let store: SessionStore | undefined;
afterEach(() => {
  stopWatching();
  store?.stop();
  store = undefined;
  Reflect.deleteProperty(navigator, 'maxTouchPoints');
});

/** O navegador oferece a instalação; `outcome` é a resposta da pessoa na janela do sistema. */
function offerInstall(outcome: 'accepted' | 'dismissed') {
  const prompt = vi.fn(() => Promise.resolve({ outcome }));
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt });
  act(() => void window.dispatchEvent(event));
  return { prompt, event };
}

describe('Configurações: App no celular (FE-154)', () => {
  const renderSection = () =>
    render(
      <MantineProvider env="test">
        <InstallApp />
      </MantineProvider>,
    );

  it('aberto pelo ícone: diz isso e a versão', () => {
    withMedia(STANDALONE);
    renderSection();
    expect(screen.getByText('Você está usando o app instalado.')).toBeVisible();
    expect(screen.getByText(/^Versão \S+$/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Instalar' })).not.toBeInTheDocument();
  });

  it('navegador que aceita: "Instalar" abre a janela do sistema, uma vez por oferta', async () => {
    asBrowser(UA.firefox);
    renderSection();
    const { prompt, event } = offerInstall('dismissed');
    expect(event.defaultPrevented).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Instalar' }));
    expect(prompt).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByRole('button')).not.toBeInTheDocument());
    expect(onAdded).not.toHaveBeenCalled();
  });

  it('depois de instalar, avisa e diz por onde abrir', () => {
    renderSection();
    offerInstall('accepted');
    act(() => void window.dispatchEvent(new Event('appinstalled')));
    expect(onAdded).toHaveBeenCalledOnce();
    expect(screen.getByText(/^O ícone está na sua tela inicial/)).toBeVisible();
  });

  it.each([
    ['iPhone', UA.iphone, 5],
    ['iPad, que se apresenta como Mac', UA.mac, 5],
  ])('%s: o passo a passo, em ordem, sem botão', async (_, userAgent, touch) => {
    asBrowser(userAgent, touch);
    const { container } = renderSection();
    const steps = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(steps.map((step) => step.textContent)).toEqual([
      'No Safari, toque em Compartilhar.',
      'Role a lista e toque em "Adicionar à Tela de Início".',
      'Deixe "Abrir como App da Web" ligado e toque em Adicionar.',
    ]);
    expect(screen.getByText(/pode pedir para você entrar na conta/)).toBeVisible();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it.each([
    ['iPhone', UA.instagramIos, /abra no Safari/],
    ['Android', UA.webviewAndroid, /abra no Chrome/],
  ])('dentro de outro app no %s: manda abrir no navegador, com o endereço', (_, ua, text) => {
    asBrowser(ua, 5);
    renderSection();
    expect(screen.getByText(text)).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Endereço do app' })).toHaveValue(
      window.location.origin,
    );
  });

  it.each([
    ['Firefox', UA.firefox],
    ['Mac', UA.mac],
  ])('%s: uma frase sobre o menu do navegador', (_, userAgent) => {
    asBrowser(userAgent);
    renderSection();
    expect(screen.getByText(/^Procure "Instalar app"/)).toBeVisible();
  });
});

describe('Convite no painel (FE-154)', () => {
  const today = todayIn('America/Sao_Paulo');
  const INVITE = { name: 'Ponha o app na tela inicial' };
  const usedFor = (days: number, dismissed = 0, dismissedOn: string | null = null) =>
    writePreference('install-invite', {
      days,
      lastDay: addDays(today, -1),
      dismissed,
      dismissedOn,
    });
  async function openDashboard() {
    window.history.replaceState(null, '', `/ciclos/${SEED.cycles.open}`);
    const hub = createChannelHub();
    store = createSessionStore({ createChannel: () => hub.channel() });
    const view = render(<App sessionStore={store} queryClient={createQueryClient()} />);
    await screen.findByRole('region', { name: 'Resumo do mês' });
    return view;
  }

  it('no iPhone, a partir do terceiro dia, leva ao passo a passo', async () => {
    asBrowser(UA.iphone, 5);
    withMedia(TOUCH);
    usedFor(2);
    const { container } = await openDashboard();
    const invite = screen.getByRole('region', INVITE);
    expect(within(invite).queryByRole('button', { name: 'Instalar' })).not.toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.click(within(invite).getByRole('link', { name: 'Ver como' }));
    expect(await screen.findByRole('heading', { name: 'App no celular' })).toBeVisible();
    expect(window.location.hash).toBe('#app-no-celular');
  });

  it.each([
    ['no segundo dia', () => usedFor(1), [TOUCH], UA.iphone],
    ['no computador', () => usedFor(9), [], UA.iphone],
    ['aberto pelo ícone', () => usedFor(9), [TOUCH, STANDALONE], UA.iphone],
    ['dentro de outro app', () => usedFor(9), [TOUCH], UA.instagramIos],
    ['dispensado há 29 dias', () => usedFor(9, 1, addDays(today, -29)), [TOUCH], UA.iphone],
    ['dispensado duas vezes', () => usedFor(9, 2, addDays(today, -400)), [TOUCH], UA.iphone],
  ])('não aparece %s', async (_, prepare, media, userAgent) => {
    asBrowser(userAgent, 5);
    withMedia(...media);
    prepare();
    await openDashboard();
    expect(screen.queryByRole('region', INVITE)).not.toBeInTheDocument();
  });

  it('dispensado, some e volta 30 dias depois', async () => {
    asBrowser(UA.iphone, 5);
    withMedia(TOUCH);
    usedFor(9, 1, addDays(today, -30));
    await openDashboard();
    await userEvent.click(screen.getByRole('button', { name: 'Dispensar o convite' }));
    expect(screen.queryByRole('region', INVITE)).not.toBeInTheDocument();
    expect(readPreference('install-invite')).toMatchObject({ dismissed: 2, dismissedOn: today });
  });

  it('no Android, recusar a janela do sistema conta como dispensar', async () => {
    asBrowser(UA.firefox, 5);
    withMedia(TOUCH);
    usedFor(9);
    await openDashboard();
    offerInstall('dismissed');
    const invite = screen.getByRole('region', INVITE);
    await userEvent.click(within(invite).getByRole('button', { name: 'Instalar' }));
    await waitFor(() => expect(screen.queryByRole('region', INVITE)).not.toBeInTheDocument());
    expect(readPreference('install-invite')).toMatchObject({ dismissed: 1, dismissedOn: today });
  });
});
