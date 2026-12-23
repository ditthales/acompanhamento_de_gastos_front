import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { db } from '@/test/db';
import { apiUrl, errorResponse } from '@/test/handlers';
import { SEED } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';
import { createSessionStore, type SessionStore } from '../session-store';

const NEW_PASSWORD = 'uma-senha-bem-nova';
const TOKEN = 'token-de-ana';
const SENT = /^Se houver uma conta com este e-mail, o link chega em alguns minutos\./;

let store: SessionStore;
beforeEach(() => {
  db.auth.signedIn = false;
});
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
  vi.useRealTimers();
});

function renderAt(path: string, options: Parameters<typeof userEvent.setup>[0] = {}) {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  return { user: userEvent.setup(options), ...render(<App sessionStore={store} />) };
}

/** Corpos dos `POST` que chegaram em `path`. */
function spyPosts(path: string) {
  const bodies: unknown[] = [];
  server.events.on('request:start', ({ request }) => {
    if (request.method === 'POST' && request.url === apiUrl(path)) {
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

describe('/esqueci-a-senha (FE-112)', () => {
  it('vem de /entrar com o e-mail digitado, fora da URL', async () => {
    const { user } = renderAt('/entrar');
    await screen.findByRole('heading', { name: 'Entrar' });
    await user.type(field('E-mail'), 'ana@exemplo.com');
    await user.click(screen.getByRole('link', { name: 'Esqueci a senha' }));
    await screen.findByRole('heading', { name: 'Esqueci a senha' });
    expect(field('E-mail')).toHaveValue('ana@exemplo.com');
    expect(window.location.href).not.toContain('ana');
  });

  it.each(['ana@exemplo.com', 'ninguem@exemplo.com'])(
    'responde igual para qualquer e-mail (%s)',
    async (email) => {
      const { user, container } = renderAt('/esqueci-a-senha');
      await screen.findByRole('heading', { name: 'Esqueci a senha' });
      expect(await axe(container)).toHaveNoViolations();
      await user.type(field('E-mail'), email);
      await user.click(screen.getByRole('button', { name: 'Enviar link' }));

      const title = await screen.findByRole('heading', { name: 'Confira seu e-mail' });
      await waitFor(() => expect(title).toHaveFocus());
      expect(screen.getByText(SENT)).toBeVisible();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(await axe(container)).toHaveNoViolations();
    },
  );

  it('"Enviar de novo" abre depois de 60 s e repete o pedido', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const bodies = spyPosts('/v1/auth/password/forgot');
    const { user } = renderAt('/esqueci-a-senha', {
      advanceTimers: (ms) => vi.advanceTimersByTime(ms),
    });
    await screen.findByRole('heading', { name: 'Esqueci a senha' });
    await user.type(field('E-mail'), 'ana@exemplo.com');
    await user.click(screen.getByRole('button', { name: 'Enviar link' }));

    const resend = await screen.findByRole('button', { name: /^Enviar de novo em (1:00|0:5\d)$/ });
    expect(resend).toBeDisabled();
    for (let i = 0; i < 61; i += 1) {
      await act(() => vi.advanceTimersByTimeAsync(1000));
    }
    await user.click(screen.getByRole('button', { name: 'Enviar de novo' }));

    await waitFor(() =>
      expect(bodies).toEqual([{ email: 'ana@exemplo.com' }, { email: 'ana@exemplo.com' }]),
    );
    expect(await screen.findByRole('button', { name: /^Enviar de novo em/ })).toBeDisabled();
  });

  it('429: avisa quando dá para tentar de novo', async () => {
    server.use(
      http.post(apiUrl('/v1/auth/password/forgot'), () =>
        HttpResponse.json(
          { error: { code: 'RATE_LIMITED', message: 'Muitas requisições.' } },
          { status: 429, headers: { 'Retry-After': '600' } },
        ),
      ),
    );
    const { user } = renderAt('/esqueci-a-senha');
    await screen.findByRole('heading', { name: 'Esqueci a senha' });
    await user.type(field('E-mail'), 'ana@exemplo.com');
    await user.click(screen.getByRole('button', { name: 'Enviar link' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Tente de novo em (10:00|9:5\d)\./);
    expect(screen.getByRole('button', { name: 'Enviar link' })).toBeDisabled();
  });
});

describe('/redefinir-senha (FE-112)', () => {
  beforeEach(() => {
    db.passwordResets = { [TOKEN]: SEED.user };
  });

  async function openForm(path = `/redefinir-senha#token=${TOKEN}`) {
    const utils = renderAt(path);
    await screen.findByRole('heading', { name: 'Criar senha nova' });
    return utils;
  }
  async function change(user: ReturnType<typeof userEvent.setup>, confirm = NEW_PASSWORD) {
    await user.type(field('Senha nova'), NEW_PASSWORD);
    await user.type(field('Confirmar senha'), confirm);
    await user.click(screen.getByRole('button', { name: 'Trocar senha' }));
  }

  it('troca a senha, vai para /entrar com o aviso, e a senha nova entra', async () => {
    const bodies = spyPosts('/v1/auth/password/reset');
    const { user, container } = await openForm();
    expect(window.location.href).not.toContain(TOKEN);
    expect(await axe(container)).toHaveNoViolations();
    await change(user);

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Senha trocada. Entre com a nova. Os outros aparelhos saíram da conta.',
    );
    expect(window.location.pathname).toBe('/entrar');
    expect(bodies).toEqual([{ token: TOKEN, new_password: NEW_PASSWORD }]);

    await user.type(field('E-mail'), 'ana@exemplo.com');
    await user.type(field('Senha'), NEW_PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Entrar' }));
    await waitFor(() => expect(store.getState().status).toBe('authenticated'));
  });

  it('usa as regras do cadastro', async () => {
    const bodies = spyPosts('/v1/auth/password/reset');
    const { user } = await openForm();
    await change(user, 'outra-coisa-qualquer');
    expect(await screen.findByText('As senhas não são iguais.')).toBeVisible();
    await user.clear(field('Senha nova'));
    await user.type(field('Senha nova'), 'curta');
    expect(await screen.findByText('A senha precisa ter de 10 a 128 caracteres.')).toBeVisible();
    expect(bodies).toHaveLength(0);
  });

  it('INVALID_TOKEN: explica e oferece pedir outro', async () => {
    const { user, container } = await openForm('/redefinir-senha#token=vencido');
    await change(user);
    const title = await screen.findByRole('heading', { name: 'Este link não vale mais' });
    await waitFor(() => expect(title).toHaveFocus());
    expect(await axe(container)).toHaveNoViolations();
    await user.click(screen.getByRole('link', { name: 'Pedir outro link' }));
    expect(await screen.findByRole('heading', { name: 'Esqueci a senha' })).toBeVisible();
  });

  it('sem token na URL: não mostra o formulário', async () => {
    renderAt('/redefinir-senha');
    expect(await screen.findByRole('heading', { name: 'Abra o link do e-mail' })).toBeVisible();
    expect(screen.queryByLabelText(/^Senha/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Pedir outro link' })).toBeVisible();
  });

  it('com sessão ativa: mostra o formulário e sai ao concluir', async () => {
    db.auth = { signedIn: true, userId: SEED.user };
    const { user } = await openForm();
    await waitFor(() => expect(store.getState().status).toBe('authenticated'));
    expect(screen.getByDisplayValue('ana@exemplo.com')).toHaveAttribute('autocomplete', 'username');
    await change(user);
    expect(await screen.findByRole('status')).toHaveTextContent(/^Senha trocada\./);
    expect(store.getState()).toMatchObject({ status: 'anonymous', user: null });
    expect(store.getAccessToken()).toBeNull();
  });

  it('erro do servidor: mostra e mantém o que foi digitado', async () => {
    server.use(http.post(apiUrl('/v1/auth/password/reset'), () => errorResponse(500, 'INTERNAL')));
    const { user } = await openForm();
    await change(user);
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(field('Senha nova')).toHaveValue(NEW_PASSWORD);
  });
});
