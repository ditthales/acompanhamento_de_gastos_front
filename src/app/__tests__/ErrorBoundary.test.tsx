import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import {
  createMemoryRouter,
  Link,
  matchRoutes,
  Outlet,
  RouterProvider,
  type RouteObject,
} from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { MantineProvider } from '@mantine/core';
import { ApiError } from '@/api/errors';
import { canReload, isChunkError, RELOAD_INTERVAL_MS, RELOAD_KEY } from '../chunk-reload';
import { browser } from '../app-update';
import { AppErrorBoundary, PageErrorBoundary } from '../ErrorBoundary';
import { reportError } from '../report-error';
import { routes } from '../routes';

const CHUNK_ERROR = new TypeError(
  'Failed to fetch dynamically imported module: https://app/assets/PeoplePage-abc.js',
);

/** O erro que cada peça lança ao desenhar. `null`: funciona. */
let broken: { page: Error | null; layout: Error | null };
let lazyPage: () => Promise<{ Component: () => React.ReactNode }>;
let reload: ReturnType<typeof vi.fn<() => void>>;
let logged: ReturnType<typeof vi.spyOn>;

function Layout() {
  if (broken.layout) throw broken.layout;
  return (
    <>
      <nav aria-label="Menu">
        <Link to="/boa">Boa</Link>
        <Link to="/sob-demanda">Sob demanda</Link>
      </nav>
      <main>
        <Outlet />
      </main>
    </>
  );
}
function Page() {
  if (broken.page) throw broken.page;
  return <h2>Página</h2>;
}

// Os mesmos dois níveis de `routes.tsx`, com telas de mentira.
const testRoutes: RouteObject[] = [
  {
    errorElement: <AppErrorBoundary />,
    hydrateFallbackElement: <p>…</p>,
    children: [
      {
        element: <Layout />,
        children: [
          {
            errorElement: <PageErrorBoundary />,
            children: [
              { path: '/', element: <Page /> },
              { path: '/boa', element: <h2>Boa</h2> },
              { path: '/sob-demanda', lazy: () => lazyPage() },
            ],
          },
        ],
      },
    ],
  },
];

function setup(path = '/') {
  const router = createMemoryRouter(testRoutes, { initialEntries: [path] });
  const utils = render(
    <StrictMode>
      <MantineProvider env="test">
        <RouterProvider router={router} onError={reportError} />
      </MantineProvider>
    </StrictMode>,
  );
  return { user: userEvent.setup(), router, ...utils };
}
const menu = () => screen.queryByRole('navigation', { name: 'Menu' });

beforeEach(() => {
  broken = { page: null, layout: null };
  lazyPage = () => Promise.reject(CHUNK_ERROR);
  reload = vi.fn<() => void>();
  vi.spyOn(browser, 'reload').mockImplementation(reload);
  logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
});

describe('erro numa tela (FE-104)', () => {
  it('mostra a mensagem com o menu funcionando, e passa por reportError', async () => {
    broken.page = new Error('quebrou');
    const { container } = setup();
    expect(
      await screen.findByRole('heading', { name: 'Esta tela teve um problema' }),
    ).toBeVisible();
    expect(menu()).toBeVisible();
    expect(screen.getByRole('link', { name: 'Ir para o painel' })).toHaveAttribute('href', '/');
    expect(logged).toHaveBeenCalledWith(broken.page);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('"Tentar de novo" monta a tela outra vez', async () => {
    broken.page = new Error('quebrou');
    const { user } = setup();
    const retry = await screen.findByRole('button', { name: 'Tentar de novo' });
    broken.page = null;
    await user.click(retry);
    expect(await screen.findByRole('heading', { name: 'Página' })).toBeVisible();
  });

  it('navegar limpa o erro', async () => {
    broken.page = new Error('quebrou');
    const { user } = setup();
    await screen.findByRole('alert');
    await user.click(screen.getByRole('link', { name: 'Boa' }));
    expect(await screen.findByRole('heading', { name: 'Boa' })).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('ApiError mostra o código da requisição', async () => {
    broken.page = new ApiError({
      status: 500,
      code: 'INTERNAL',
      message: 'x',
      requestId: 'req-123',
    });
    setup();
    expect(await screen.findByText('Código: req-123')).toBeVisible();
  });
});

describe('erro no layout (FE-104)', () => {
  it('ocupa a tela inteira, e o painel abre do zero', async () => {
    broken.layout = new Error('quebrou');
    const { container } = setup();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Esta tela teve um problema' }),
    ).toBeVisible();
    expect(menu()).toBeNull();
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('arquivo de versão antiga (FE-104)', () => {
  const UPDATE = 'Há uma versão nova do app';

  it('recarrega sozinho, já na URL pedida, e uma vez só', async () => {
    const { user, router } = setup();
    await user.click(await screen.findByRole('link', { name: 'Sob demanda' }));
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(router.state.location.pathname).toBe('/sob-demanda');
    expect(screen.queryByText(UPDATE)).toBeNull();
  });

  it('se falhar de novo logo depois, oferece "Atualizar" em vez de recarregar sem fim', async () => {
    sessionStorage.setItem(RELOAD_KEY, String(Date.now() - RELOAD_INTERVAL_MS + 5_000));
    const { user, container } = setup('/sob-demanda');
    expect(await screen.findByRole('heading', { name: UPDATE })).toBeVisible();
    expect(menu()).toBeVisible();
    expect(reload).not.toHaveBeenCalled();
    expect(await axe(container)).toHaveNoViolations();
    await user.click(screen.getByRole('button', { name: 'Atualizar' }));
    expect(reload).toHaveBeenCalledOnce();
  });

  it('passados 30 s, pode recarregar de novo', () => {
    sessionStorage.setItem(RELOAD_KEY, String(Date.now() - RELOAD_INTERVAL_MS));
    expect(canReload()).toBe(true);
  });

  it('sem sessionStorage não recarrega sozinho', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('bloqueado', 'SecurityError');
    });
    setup('/sob-demanda');
    expect(await screen.findByRole('heading', { name: UPDATE })).toBeVisible();
    expect(reload).not.toHaveBeenCalled();
  });

  it('sem internet espera a conexão, sem trocar o app pela página de erro do navegador', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    setup('/sob-demanda');
    expect(await screen.findByRole('heading', { name: 'Você está sem internet' })).toBeVisible();
    expect(reload).not.toHaveBeenCalled();
    online.mockReturnValue(true);
    act(() => void window.dispatchEvent(new Event('online')));
    // O texto aparece antes de o React começar a ouvir a conexão; ao começar, ele confere o estado de novo.
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
  });

  it.each([
    ['Failed to fetch dynamically imported module: https://a/b.js', true],
    ['error loading dynamically imported module: https://a/b.js', true],
    ['Importing a module script failed.', true],
    ['Unable to preload CSS for /assets/a.css', true],
    ['Failed to fetch', false],
  ])('reconhece a falha de import(): %s', (message, expected) => {
    expect(isChunkError(new TypeError(message))).toBe(expected);
  });
});

it.each([
  ['/pessoas', 2],
  ['/entrar', 1],
])('as rotas do app: %s tem %i nível(is) de erro', (path, levels) => {
  const matches = matchRoutes(routes, path) ?? [];
  expect(matches.filter(({ route }) => Boolean(route.errorElement))).toHaveLength(levels);
});
