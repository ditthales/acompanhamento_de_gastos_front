import { MantineProvider } from '@mantine/core';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { createBrowserRouter, Outlet, RouterProvider } from 'react-router';
import { trackHistory } from '@/lib/history-trail';
import { BackLink } from '../BackLink';

const Page = () => <BackLink to="/prestacoes">Prestações</BackLink>;

function open(path: string) {
  window.history.replaceState(null, '', path);
  const router = createBrowserRouter([
    {
      element: <Outlet />,
      children: [
        { path: 'prestacoes/:id', element: <Page /> },
        { path: '*', element: <p>outra tela</p> },
      ],
    },
  ]);
  trackHistory(router);
  render(
    <MantineProvider env="test">
      <RouterProvider router={router} />
    </MantineProvider>,
  );
  return { router, user: userEvent.setup(), go: (to: string) => act(() => router.navigate(to)) };
}
const here = () => window.location.pathname + window.location.search;

beforeEach(() => sessionStorage.clear());

describe('BackLink (FE-151)', () => {
  it('aberta direto pelo endereço, leva à tela mãe', async () => {
    const { user } = open('/prestacoes/1');
    await user.click(screen.getByRole('link', { name: 'Prestações' }));
    expect(here()).toBe('/prestacoes');
  });

  it('vinda de outra tela, volta para ela com os filtros e não diz o nome da mãe', async () => {
    const { user, go } = open('/ciclos/9');
    await go('/ciclos/9?pendentes=1');
    await go('/prestacoes/1');
    const link = screen.getByRole('link', { name: 'Voltar' });
    expect(link).toHaveAttribute('href', '/ciclos/9?pendentes=1');
    const length = window.history.length;
    await user.click(link);
    await waitFor(() => expect(here()).toBe('/ciclos/9?pendentes=1'));
    // Voltou no histórico, em vez de criar mais uma posição.
    expect(window.history.length).toBe(length);
  });

  it('vinda da tela mãe, mantém o nome dela', async () => {
    const { go } = open('/prestacoes?tipo=receber');
    await go('/prestacoes/1');
    expect(screen.getByRole('link', { name: 'Prestações' })).toHaveAttribute(
      'href',
      '/prestacoes?tipo=receber',
    );
  });

  it('um diálogo aberto e fechado nesta tela não conta como tela anterior', async () => {
    const { user, go, router } = open('/pessoas');
    await go('/prestacoes/1');
    await go('/prestacoes/1?dialog=editar');
    await act(() => router.navigate('/prestacoes/1', { replace: true }));
    await user.click(screen.getByRole('link', { name: 'Voltar' }));
    await waitFor(() => expect(here()).toBe('/pessoas'));
  });

  it.each(['/entrar', '/trocar-espaco/2', '/convite', '/'])('não volta para %s', async (before) => {
    const { go } = open('/pessoas');
    await go(before);
    await go('/prestacoes/1');
    expect(screen.getByRole('link', { name: 'Prestações' })).toHaveAttribute('href', '/prestacoes');
  });
});
