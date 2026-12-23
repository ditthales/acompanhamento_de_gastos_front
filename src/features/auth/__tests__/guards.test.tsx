import { Button, MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { mockAuthResponse, mockMe } from '@/test/handlers';
import { db } from '@/test/db';
import { createChannelHub, userQueries } from '@/test/session';
import { Can, RequireAnonymous, RequireAuth } from '../guards';
import { SessionProvider } from '../session';
import { createSessionStore, type SessionStore } from '../session-store';

function Where({ name }: { name: string }) {
  const location = useLocation();
  return (
    <>
      <h1>{name}</h1>
      <p data-testid="location">{location.pathname + location.search}</p>
      <Can role="editor">
        <Button>Novo lançamento</Button>
      </Can>
    </>
  );
}

const routes = [
  {
    element: <RequireAnonymous />,
    children: [{ path: '/entrar', element: <Where name="Entrar" /> }],
  },
  {
    element: <RequireAuth />,
    children: [
      { path: '/', element: <Where name="Início" /> },
      { path: '/ciclos', element: <Where name="Ciclos" /> },
    ],
  },
];

let store: SessionStore;
afterEach(() => store.stop());

function setup(path: string, hub = createChannelHub()) {
  store = createSessionStore({ createChannel: () => hub.channel() });
  const queryClient = new QueryClient();
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <MantineProvider>
      <QueryClientProvider client={queryClient}>
        <SessionProvider store={store}>
          <RouterProvider router={router} />
        </SessionProvider>
      </QueryClientProvider>
    </MantineProvider>,
  );
  return { hub, queryClient, router };
}

describe('RequireAuth', () => {
  it('mostra carregando e depois a rota quando o boot dá certo', async () => {
    setup('/ciclos');
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Ciclos' })).toBeVisible();
  });

  it('refresh 401: rota protegida redireciona para /entrar com next', async () => {
    db.auth.signedIn = false;
    setup('/ciclos?conta=nubank');

    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeVisible();
    expect(screen.getByTestId('location')).toHaveTextContent(
      '/entrar?next=%2Fciclos%3Fconta%3Dnubank',
    );
  });

  it('depois do login volta para a rota protegida do next', async () => {
    db.auth.signedIn = false;
    setup('/ciclos?conta=nubank');
    await screen.findByRole('heading', { name: 'Entrar' });

    db.auth.signedIn = true;
    await act(() => store.login(mockAuthResponse));

    expect(await screen.findByRole('heading', { name: 'Ciclos' })).toBeVisible();
    expect(screen.getByTestId('location')).toHaveTextContent('/ciclos?conta=nubank');
  });
});

describe('RequireAnonymous', () => {
  it('manda usuário logado para /', async () => {
    setup('/entrar');
    expect(await screen.findByRole('heading', { name: 'Início' })).toBeVisible();
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/$/);
  });

  it('respeita next interno', async () => {
    setup('/entrar?next=%2Fciclos');
    expect(await screen.findByRole('heading', { name: 'Ciclos' })).toBeVisible();
  });

  it('ignora next externo (redirecionamento aberto)', async () => {
    setup('/entrar?next=%2F%2Fsite-malicioso.com');
    expect(await screen.findByRole('heading', { name: 'Início' })).toBeVisible();
  });
});

describe('logout vindo de outra aba', () => {
  it('limpa o cache e leva para /entrar', async () => {
    const { hub, queryClient } = setup('/ciclos');
    await screen.findByRole('heading', { name: 'Ciclos' });
    queryClient.setQueryData(['ws', mockMe.default_workspace_id, 'accounts'], { items: [] });

    act(() => hub.receive({ type: 'logout' }));

    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeVisible();
    expect(screen.getByTestId('location')).toHaveTextContent('/entrar?next=%2Fciclos');
    expect(userQueries(queryClient)).toHaveLength(0);
  });
});

describe('Can / useCan', () => {
  it('owner vê botões de escrita', async () => {
    setup('/');
    expect(await screen.findByRole('button', { name: 'Novo lançamento' })).toBeVisible();
  });

  it('viewer não vê botões de escrita', async () => {
    setup('/');
    await screen.findByRole('heading', { name: 'Início' });

    await act(() =>
      store.login({ ...mockAuthResponse, default_workspace_id: mockMe.workspaces[1]!.id }),
    );

    expect(store.getState().role).toBe('viewer');
    expect(screen.queryByRole('button', { name: 'Novo lançamento' })).not.toBeInTheDocument();
  });
});
