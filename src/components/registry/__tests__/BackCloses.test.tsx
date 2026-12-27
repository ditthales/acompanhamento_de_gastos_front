import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, useState } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { BackCloses } from '../BackCloses';

function Page() {
  const [opened, setOpened] = useState(false);
  return (
    <>
      <button onClick={() => setOpened((v) => !v)}>alternar</button>
      <p>{opened ? 'aberto' : 'fechado'}</p>
      {opened && <BackCloses onBack={() => setOpened(false)} />}
    </>
  );
}

const index = () => (window.history.state as { idx: number }).idx;

async function openPanel() {
  window.history.replaceState(null, '', '/cadastros/contas?arquivadas=1');
  const router = createBrowserRouter([{ path: '*', element: <Page /> }]);
  render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
  const user = userEvent.setup();
  await user.click(screen.getByRole('button'));
  await waitFor(() => expect(index()).toBe(1));
  return { user, router };
}

describe('BackCloses (FE-151)', () => {
  it('voltar fecha o painel e fica na tela', async () => {
    await openPanel();
    act(() => window.history.back());
    expect(await screen.findByText('fechado')).toBeVisible();
    expect(index()).toBe(0);
    expect(window.location.search).toBe('?arquivadas=1');
  });

  it('fechar de outro jeito não deixa posição sobrando', async () => {
    const { user } = await openPanel();
    await user.click(screen.getByRole('button'));
    await waitFor(() => expect(index()).toBe(0));
    expect(screen.getByText('fechado')).toBeVisible();
  });

  it('um link do painel segue para a outra tela', async () => {
    const { user, router } = await openPanel();
    await act(() => router.navigate('/ciclos'));
    await user.click(screen.getByRole('button'));
    expect(window.location.pathname).toBe('/ciclos');
    expect(index()).toBe(2);
  });
});
