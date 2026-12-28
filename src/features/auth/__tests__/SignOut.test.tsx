import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { QueryClient } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createQueryClient } from '@/api/query-client';
import { APP_STORAGE_PREFIX, writePreference } from '@/lib/storage';
import { apiUrl } from '@/test/handlers';
import { db } from '@/test/db';
import { SEED } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub, userQueries } from '@/test/session';
import { reloadFromBfcacheWhenSignedOut } from '../session';
import { createSessionStore, type SessionStore } from '../session-store';

const OPEN = SEED.cycles.open;

let store: SessionStore;
afterEach(() => {
  store.stop();
  localStorage.clear();
});

async function renderSignedIn(path = `/ciclos/${OPEN}`, heading = 'dez-26-jan-27') {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const queryClient: QueryClient = createQueryClient();
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={queryClient} />);
  await screen.findByRole('heading', { name: heading });
  // Espera o seletor carregar: o cache passa a ter ciclos e workspace.
  await waitFor(() =>
    expect(screen.getByRole('combobox', { name: 'Ciclo' })).toHaveValue('dez-26-jan-27'),
  );
  return { user, hub, queryClient, ...utils };
}

async function clickSignOut(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Conta de Ana' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Sair' }));
}

async function expectSignInScreen() {
  expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeVisible();
  await waitFor(() => expect(window.location.pathname).toBe('/entrar'));
  expect(window.location.search).toBe('');
}

describe('menu do usuário (FE-012)', () => {
  it('mostra nome, e-mail, Configurações e Sair, sem violações de acessibilidade', async () => {
    const { user, container } = await renderSignedIn();
    expect(await axe(container)).toHaveNoViolations();
    await user.click(screen.getByRole('button', { name: 'Conta de Ana' }));

    const menu = await screen.findByRole('menu');
    expect(within(menu).getByText('Ana')).toBeVisible();
    expect(within(menu).getByText('ana@exemplo.com')).toBeVisible();
    expect(within(menu).getByRole('menuitem', { name: 'Configurações' })).toHaveAttribute(
      'href',
      '/configuracoes',
    );
    expect(within(menu).getByRole('menuitem', { name: 'Sair' })).toBeVisible();
    // O Mantine põe no menu aberto um `div role="presentation" tabindex="-1"` (sentinela do foco),
    // que o axe acusa em `aria-required-children`. É da biblioteca, não do menu do app.
    expect(
      await axe(document.body, { rules: { 'aria-required-children': { enabled: false } } }),
    ).toHaveNoViolations();
  });
});

describe('Sair (FE-012)', () => {
  it('chama o logout, limpa a sessão e todo o cache, avisa as outras abas e vai para /entrar', async () => {
    let calls = 0;
    let csrf: string | null = null;
    server.use(
      http.post(apiUrl('/v1/auth/logout'), ({ request }) => {
        calls += 1;
        csrf = request.headers.get('X-Requested-With');
        db.auth.signedIn = false;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { user, hub, queryClient } = await renderSignedIn();
    expect(queryClient.getQueryCache().getAll().length).toBeGreaterThan(0);

    await clickSignOut(user);

    await expectSignInScreen();
    expect(calls).toBe(1);
    expect(csrf).toBe('fetch');
    expect(store.getState()).toMatchObject({ status: 'anonymous', user: null });
    expect(store.getAccessToken()).toBeNull();
    expect(userQueries(queryClient)).toHaveLength(0);
    expect(hub.sent).toContainEqual({ type: 'logout', account: SEED.user });
  });

  it('falha de rede no logout ainda leva a /entrar e limpa o cache', async () => {
    server.use(http.post(apiUrl('/v1/auth/logout'), () => HttpResponse.error()));
    const { user, queryClient } = await renderSignedIn();

    await clickSignOut(user);

    await expectSignInScreen();
    expect(store.getState().status).toBe('anonymous');
    expect(userQueries(queryClient)).toHaveLength(0);
  });

  it('500 no logout também limpa tudo', async () => {
    server.use(
      http.post(apiUrl('/v1/auth/logout'), () =>
        HttpResponse.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 500 }),
      ),
    );
    const { user, queryClient } = await renderSignedIn();

    await clickSignOut(user);

    await expectSignInScreen();
    expect(userQueries(queryClient)).toHaveLength(0);
  });

  it('remove as preferências da pessoa e deixa as de fora: só fica anotado que ninguém está escolhido', async () => {
    writePreference('last-account', 'acc-1');
    writePreference('split-rule-by-category', { food: 'rule-1' });
    writePreference('onboarding-skipped', ['people']);
    localStorage.setItem('outra-coisa', 'fica');
    const { user } = await renderSignedIn();

    await clickSignOut(user);

    await expectSignInScreen();
    const appKeys = Object.keys(localStorage).filter((k) => k.startsWith(APP_STORAGE_PREFIX));
    expect(appKeys).toEqual([`${APP_STORAGE_PREFIX}account`]);
    expect(localStorage.getItem(`${APP_STORAGE_PREFIX}account`)).toBe('""');
    expect(localStorage.getItem('outra-coisa')).toBe('fica');
  });

  it('voltar no navegador depois de sair não mostra dados financeiros', async () => {
    const { user } = await renderSignedIn('/ciclos', 'Ciclos');
    const nav = screen.getByRole('navigation', { name: 'Menu principal' });
    await user.click(within(nav).getByRole('link', { name: 'Painel' }));
    await screen.findByRole('heading', { name: 'dez-26-jan-27' });

    await clickSignOut(user);
    await expectSignInScreen();

    const popped: string[] = [];
    const onPop = () => popped.push(window.location.pathname);
    window.addEventListener('popstate', onPop);
    act(() => window.history.back());
    // O navegador voltou para a rota logada (/ciclos) e o guarda devolveu para /entrar.
    await waitFor(() => expect(popped).toEqual(['/ciclos']));
    window.removeEventListener('popstate', onPop);

    await waitFor(() => expect(window.location.pathname).toBe('/entrar'));
    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeVisible();
    expect(screen.queryByRole('combobox', { name: 'Ciclo' })).not.toBeInTheDocument();
    expect(screen.queryByText('dez-26-jan-27')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'dez-26-jan-27' })).not.toBeInTheDocument();
  });
});

describe('página que volta do bfcache', () => {
  function pageshow(persisted: boolean) {
    const event = new Event('pageshow') as PageTransitionEvent;
    Object.defineProperty(event, 'persisted', { value: persisted });
    window.dispatchEvent(event);
  }

  it('recarrega se a sessão não está ativa', () => {
    const reload = vi.fn();
    const off = reloadFromBfcacheWhenSignedOut(
      { getState: () => ({ status: 'anonymous' }) as never },
      reload,
    );
    pageshow(false);
    expect(reload).not.toHaveBeenCalled();
    pageshow(true);
    expect(reload).toHaveBeenCalledOnce();
    off();
  });

  it('não recarrega com a sessão ativa', () => {
    const reload = vi.fn();
    const off = reloadFromBfcacheWhenSignedOut(
      { getState: () => ({ status: 'authenticated' }) as never },
      reload,
    );
    pageshow(true);
    expect(reload).not.toHaveBeenCalled();
    off();
  });
});
