import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { apiUrl, errorResponse } from '@/test/handlers';
import { db } from '@/test/db';
import { SEED_PASSWORD } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';
import { createSessionStore, type SessionStore } from '../session-store';

const EMAIL = 'ana@exemplo.com';

let store: SessionStore;
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
  vi.useRealTimers();
});
beforeEach(() => {
  db.auth.signedIn = false;
});

async function renderSignIn(path = '/entrar', options: Parameters<typeof userEvent.setup>[0] = {}) {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup(options);
  const utils = render(<App sessionStore={store} />);
  await screen.findByRole('heading', { name: 'Entrar' });
  return { user, ...utils };
}

/** Corpos que chegaram em `POST /v1/auth/login`, sem trocar a resposta do mock. */
function spyLogin() {
  const bodies: unknown[] = [];
  server.events.on('request:start', ({ request }) => {
    if (request.method === 'POST' && request.url === apiUrl('/v1/auth/login')) {
      void request
        .clone()
        .json()
        .then((body) => bodies.push(body));
    }
  });
  return bodies;
}

const field = (name: string) =>
  screen.getByLabelText(new RegExp(`^${name}`), { selector: 'input' });
const submit = () => screen.getByRole('button', { name: 'Entrar' });

async function fill(
  user: ReturnType<typeof userEvent.setup>,
  { email = EMAIL, password = SEED_PASSWORD } = {},
) {
  if (email) await user.type(field('E-mail'), email);
  if (password) await user.type(field('Senha'), password);
}

describe('/entrar (FE-011)', () => {
  it('sucesso grava a sessão e navega para o next', async () => {
    const bodies = spyLogin();
    const { user } = await renderSignIn('/entrar?next=%2Fpessoas%3Faba%3D1');
    await fill(user);
    await user.click(submit());

    await waitFor(() => expect(window.location.pathname).toBe('/pessoas'));
    expect(window.location.search).toBe('?aba=1');
    expect(bodies).toEqual([{ email: EMAIL, password: SEED_PASSWORD }]);
    expect(store.getState()).toMatchObject({ status: 'authenticated', user: { email: EMAIL } });
  });

  it('volta para a rota protegida de origem', async () => {
    window.history.replaceState(null, '', '/pessoas');
    const hub = createChannelHub();
    store = createSessionStore({ createChannel: () => hub.channel() });
    const user = userEvent.setup();
    render(<App sessionStore={store} />);
    await screen.findByRole('heading', { name: 'Entrar' });
    expect(window.location.search).toBe('?next=%2Fpessoas');

    await fill(user);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(window.location.pathname).toBe('/pessoas'));
  });

  it('sem next vai para /', async () => {
    const { user } = await renderSignIn();
    await fill(user);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(window.location.pathname).not.toBe('/entrar'));
    expect(store.getState().status).toBe('authenticated');
  });

  it('next externo é ignorado', async () => {
    const { user } = await renderSignIn('/entrar?next=%2F%2Fsite-malicioso.com');
    await fill(user);
    await user.click(submit());
    await waitFor(() => expect(window.location.pathname).not.toBe('/entrar'));
    expect(window.location.href).not.toContain('site-malicioso');
  });

  it('401 INVALID_CREDENTIALS mostra a mensagem genérica, mantém o e-mail e limpa a senha', async () => {
    const { user } = await renderSignIn();
    await fill(user, { password: 'senha-errada' });
    await user.click(submit());

    expect(await screen.findByRole('alert')).toHaveTextContent('E-mail ou senha incorretos.');
    expect(field('E-mail')).toHaveValue(EMAIL);
    expect(field('Senha')).toHaveValue('');
    expect(field('Senha')).toHaveFocus();
    expect(window.location.pathname).toBe('/entrar');
    expect(store.getState().status).toBe('anonymous');
  });

  it('e-mail inexistente mostra a mesma mensagem (não revela se a conta existe)', async () => {
    const { user } = await renderSignIn();
    await fill(user, { email: 'ninguem@exemplo.com' });
    await user.click(submit());

    expect(await screen.findByRole('alert')).toHaveTextContent(/^E-mail ou senha incorretos\.$/);
  });

  it('campos vazios não chamam a API', async () => {
    const bodies = spyLogin();
    const { user } = await renderSignIn();
    await user.click(submit());

    expect(await screen.findAllByText('Campo obrigatório.')).toHaveLength(2);
    expect(field('Senha')).toHaveAttribute('aria-invalid', 'true');
    expect(bodies).toHaveLength(0);
  });

  it('429 desabilita o botão pelo Retry-After e reabilita no fim', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    server.use(
      http.post(apiUrl('/v1/auth/login'), () =>
        HttpResponse.json(
          { error: { code: 'RATE_LIMITED', message: 'Muitas tentativas.' } },
          { status: 429, headers: { 'Retry-After': '75' } },
        ),
      ),
    );
    const { user } = await renderSignIn('/entrar', { advanceTimers: vi.advanceTimersByTime });
    await fill(user);
    await user.click(submit());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Muitas tentativas. Tente de novo em alguns minutos.');
    expect(alert).toHaveTextContent('em 1:15');
    expect(submit()).toBeDisabled();

    for (let i = 0; i < 74; i++) await act(() => vi.advanceTimersByTime(1000));
    expect(submit()).toBeDisabled();
    expect(alert).toHaveTextContent('em 0:01');

    await act(() => vi.advanceTimersByTime(1000));
    expect(submit()).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('o mock bloqueia o e-mail depois de 5 falhas seguidas (BE-010)', async () => {
    const { user } = await renderSignIn();
    await user.type(field('E-mail'), EMAIL);
    for (let i = 0; i < 5; i++) {
      await user.type(field('Senha'), 'senha-errada');
      await user.click(submit());
      await screen.findByText('E-mail ou senha incorretos.');
    }
    await user.type(field('Senha'), SEED_PASSWORD);
    await user.click(submit());

    expect(
      await screen.findByText('Muitas tentativas. Tente de novo em alguns minutos.'),
    ).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('em 15:00');
    expect(submit()).toBeDisabled();
  });

  it('botão fica desabilitado enquanto envia', async () => {
    let release: () => void = () => undefined;
    server.use(
      http.post(apiUrl('/v1/auth/login'), async () => {
        await new Promise<void>((resolve) => (release = resolve));
        return HttpResponse.json(
          { error: { code: 'INVALID_CREDENTIALS', message: 'x' } },
          { status: 401 },
        );
      }),
    );
    const { user } = await renderSignIn();
    await fill(user);
    await user.click(submit());

    await waitFor(() => expect(submit()).toBeDisabled());
    release();
    await waitFor(() => expect(submit()).toBeEnabled());
  });

  it('erro de rede mostra aviso genérico', async () => {
    server.use(http.post(apiUrl('/v1/auth/login'), () => HttpResponse.error()));
    const { user } = await renderSignIn();
    await fill(user);
    await user.click(submit());

    expect(await screen.findByRole('alert')).not.toHaveTextContent('E-mail ou senha incorretos.');
    expect(field('Senha')).toHaveValue(SEED_PASSWORD);
  });

  it('formulário é POST, com autocomplete certo, e a senha não vai para a URL nem para o console', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      vi.spyOn(console, method),
    );
    const { user } = await renderSignIn();
    expect(screen.getByRole('form', { name: 'Entrar' })).toHaveAttribute('method', 'post');
    expect(field('E-mail')).toHaveAttribute('autocomplete', 'email');
    expect(field('Senha')).toHaveAttribute('autocomplete', 'current-password');

    await fill(user);
    await user.click(submit());
    await waitFor(() => expect(window.location.pathname).not.toBe('/entrar'));

    expect(window.location.href).not.toContain(SEED_PASSWORD);
    for (const spy of spies) {
      expect(JSON.stringify(spy.mock.calls)).not.toContain(SEED_PASSWORD);
      spy.mockRestore();
    }
  });

  it('tem link "Criar conta" e não tem "Esqueci a senha"', async () => {
    const { user } = await renderSignIn();
    expect(screen.queryByText(/esqueci/i)).not.toBeInTheDocument();
    await user.click(await screen.findByRole('link', { name: 'Criar conta' }));
    await waitFor(() => expect(window.location.pathname).toBe('/cadastro'));
  });

  it.each(['invite', 'closed'] as const)('modo %s: esconde "Criar conta"', async (mode) => {
    let read = false;
    server.use(
      http.get(apiUrl('/v1/auth/registration'), () => {
        read = true;
        return HttpResponse.json({ mode });
      }),
    );
    await renderSignIn();
    await waitFor(() => expect(read).toBe(true));
    expect(screen.queryByText('Ainda não tem conta?')).not.toBeInTheDocument();
  });

  it('sem conseguir ler o modo, mostra "Criar conta"', async () => {
    server.use(http.get(apiUrl('/v1/auth/registration'), () => errorResponse(500, 'INTERNAL')));
    await renderSignIn();
    expect(await screen.findByRole('link', { name: 'Criar conta' })).toBeVisible();
  });

  it('mostrar senha usa aria-pressed', async () => {
    const { user } = await renderSignIn();
    const toggle = screen.getByRole('button', { name: 'Mostrar senha' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(field('Senha')).toHaveAttribute('type', 'text');
  });

  it('sem violações de acessibilidade, também com erro', async () => {
    const { container, user } = await renderSignIn();
    expect(await axe(container)).toHaveNoViolations();
    await fill(user, { password: 'senha-errada' });
    await user.click(submit());
    await screen.findByRole('alert');
    expect(await axe(container)).toHaveNoViolations();
  });
});
