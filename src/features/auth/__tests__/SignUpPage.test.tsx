import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { apiUrl, errorResponse } from '@/test/handlers';
import { db } from '@/test/db';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';
import { createSessionStore, type SessionStore } from '../session-store';

const PASSWORD = 'uma-senha-longa';

let store: SessionStore;
afterEach(() => store.stop());
beforeEach(() => {
  db.auth.signedIn = false;
});

async function renderSignUp(path = '/cadastro') {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} />);
  await screen.findByRole('heading', { name: 'Criar conta' });
  await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
  return { user, ...utils };
}

/** Corpos que chegaram em `POST /v1/auth/register`, sem trocar a resposta do mock. */
function spyRegister() {
  const bodies: unknown[] = [];
  server.events.on('request:start', ({ request }) => {
    if (request.method === 'POST' && request.url === apiUrl('/v1/auth/register')) {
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

async function fill(
  user: ReturnType<typeof userEvent.setup>,
  values: { name?: string; email?: string; password?: string; confirm?: string } = {},
) {
  const { name = 'Bruno', email = 'bruno@exemplo.com', password = PASSWORD } = values;
  const confirm = values.confirm ?? password;
  if (name) await user.type(field('Nome'), name);
  if (email) await user.type(field('E-mail'), email);
  if (password) await user.type(field('Senha'), password);
  if (confirm) await user.type(field('Confirmar senha'), confirm);
}

const submit = () => screen.getByRole('button', { name: 'Criar conta' });

describe('/cadastro (FE-010)', () => {
  afterEach(() => server.events.removeAllListeners());

  it('senha com 9 caracteres mostra erro e não chama a API', async () => {
    const bodies = spyRegister();
    const { user } = await renderSignUp();
    await fill(user, { password: '123456789' });
    await user.click(submit());

    expect(await screen.findByText('A senha precisa ter de 10 a 128 caracteres.')).toBeVisible();
    expect(bodies).toHaveLength(0);
    expect(window.location.pathname).toBe('/cadastro');
  });

  it('confirmação diferente mostra erro', async () => {
    const bodies = spyRegister();
    const { user } = await renderSignUp();
    await fill(user, { confirm: 'outra-senha-longa' });
    await user.click(submit());

    expect(await screen.findByText('As senhas não são iguais.')).toBeVisible();
    expect(field('Confirmar senha')).toHaveAttribute('aria-invalid', 'true');
    expect(bodies).toHaveLength(0);
  });

  it('não envia com e-mail inválido nem nome vazio', async () => {
    const bodies = spyRegister();
    const { user } = await renderSignUp();
    await fill(user, { name: '', email: 'bruno@' });
    await user.click(submit());

    expect(await screen.findByText('Informe um e-mail válido.')).toBeVisible();
    expect(screen.getByText('Use de 1 a 80 caracteres.')).toBeVisible();
    expect(bodies).toHaveLength(0);
  });

  it('sucesso chama /register com o corpo certo e navega para /bem-vindo', async () => {
    const bodies = spyRegister();
    const { user } = await renderSignUp();
    await fill(user, { name: '  Bruno ', email: 'Bruno@Exemplo.com ' });
    await user.click(submit());

    await waitFor(() => expect(window.location.pathname).toBe('/bem-vindo'));
    expect(await screen.findByRole('heading', { name: 'Olá, Bruno' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Configurar depois' })).toBeVisible();
    expect(bodies).toEqual([
      { display_name: 'Bruno', email: 'Bruno@Exemplo.com', password: PASSWORD },
    ]);
    expect(store.getState()).toMatchObject({
      status: 'authenticated',
      user: { email: 'bruno@exemplo.com', display_name: 'Bruno' },
    });
  });

  it('vai para /bem-vindo mesmo com ?next= na URL', async () => {
    const { user } = await renderSignUp('/cadastro?next=%2Fciclos');
    await fill(user);
    await user.click(submit());
    await waitFor(() => expect(window.location.pathname).toBe('/bem-vindo'));
  });

  it('409 EMAIL_TAKEN mostra a mensagem no campo e-mail, sem limpar o formulário', async () => {
    const { user } = await renderSignUp();
    await fill(user, { email: 'ana@exemplo.com' });
    await user.click(submit());

    expect(await screen.findByText('Este e-mail já tem conta.')).toBeVisible();
    expect(field('E-mail')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('link', { name: 'Entrar' })).toHaveAttribute('href', '/entrar');
    expect(field('Nome')).toHaveValue('Bruno');
    expect(field('E-mail')).toHaveValue('ana@exemplo.com');
    expect(field('Senha')).toHaveValue(PASSWORD);
    expect(window.location.pathname).toBe('/cadastro');
  });

  it('400 com erros por campo marca os campos', async () => {
    server.use(
      http.post(apiUrl('/v1/auth/register'), () =>
        errorResponse(400, 'VALIDATION_ERROR', [{ field: 'password', issue: 'invalid' }]),
      ),
    );
    const { user } = await renderSignUp();
    await fill(user);
    await user.click(submit());

    await waitFor(() => expect(field('Senha')).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.getByText('Valor inválido.')).toBeVisible();
  });

  it('429 avisa e desabilita o botão pelo Retry-After', async () => {
    server.use(
      http.post(apiUrl('/v1/auth/register'), () =>
        HttpResponse.json(
          { error: { code: 'RATE_LIMITED', message: 'Muitas requisições.' } },
          { status: 429, headers: { 'Retry-After': '30' } },
        ),
      ),
    );
    const { user } = await renderSignUp();
    await fill(user);
    await user.click(submit());

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Muitas tentativas. Tente de novo em 30 s.',
    );
    expect(submit()).toBeDisabled();
  });

  it('botão fica desabilitado enquanto envia', async () => {
    let release: () => void = () => undefined;
    server.use(
      http.post(apiUrl('/v1/auth/register'), async () => {
        await new Promise<void>((resolve) => (release = resolve));
        return errorResponse(409, 'EMAIL_TAKEN', [{ field: 'email', issue: 'users_email_key' }]);
      }),
    );
    const { user } = await renderSignUp();
    await fill(user);
    await user.click(submit());

    await waitFor(() => expect(submit()).toBeDisabled());
    release();
    await waitFor(() => expect(submit()).toBeEnabled());
  });

  it('mostrar senha alterna os dois campos e usa aria-pressed', async () => {
    const { user } = await renderSignUp();
    const toggle = screen.getByRole('button', { name: 'Mostrar senha' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(field('Senha')).toHaveAttribute('type', 'password');

    await user.click(toggle);

    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(field('Senha')).toHaveAttribute('type', 'text');
    expect(field('Confirmar senha')).toHaveAttribute('type', 'text');
  });

  it('formulário é POST, com autocomplete certo, e a senha não vai para a URL nem para o console', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      vi.spyOn(console, method),
    );
    const { user } = await renderSignUp();
    expect(screen.getByRole('form', { name: 'Criar conta' })).toHaveAttribute('method', 'post');
    expect(field('Nome')).toHaveAttribute('autocomplete', 'name');
    expect(field('E-mail')).toHaveAttribute('autocomplete', 'email');
    expect(field('Senha')).toHaveAttribute('autocomplete', 'new-password');

    await fill(user);
    await user.click(submit());
    await waitFor(() => expect(window.location.pathname).toBe('/bem-vindo'));

    expect(window.location.href).not.toContain(PASSWORD);
    for (const spy of spies) {
      expect(JSON.stringify(spy.mock.calls)).not.toContain(PASSWORD);
      spy.mockRestore();
    }
  });

  it('link "Já tenho conta" leva para /entrar', async () => {
    const { user } = await renderSignUp();
    await user.click(screen.getByRole('link', { name: 'Já tenho conta' }));
    await waitFor(() => expect(window.location.pathname).toBe('/entrar'));
  });

  it('sem violações de acessibilidade', async () => {
    const { container } = await renderSignUp();
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('/cadastro por convite (FE-111)', () => {
  const REFUSED = /^Este convite não vale mais\. Peça um novo a quem te convidou\./;
  const codeField = () => screen.getByLabelText(/^Código do convite/, { selector: 'input' });

  beforeEach(() => {
    db.registration = { mode: 'invite', invites: { 'codigo-bom': null } };
  });
  afterEach(() => server.events.removeAllListeners());

  it('o link abre o formulário e o código sai do endereço sem criar histórico', async () => {
    const bodies = spyRegister();
    const entries = window.history.length;
    const { user } = await renderSignUp('/cadastro#convite=codigo-bom');
    expect(field('Nome')).toBeVisible();
    expect(screen.queryByLabelText(/^Código do convite/)).not.toBeInTheDocument();
    expect(window.location.href).not.toContain('codigo-bom');
    expect(window.location.hash).toBe('');
    expect(window.history.length).toBe(entries);

    await fill(user);
    await user.click(submit());
    await waitFor(() => expect(window.location.pathname).toBe('/bem-vindo'));
    expect(bodies).toEqual([
      expect.objectContaining({ email: 'bruno@exemplo.com', invite_code: 'codigo-bom' }),
    ]);
  });

  it.each(['codigo-bom', ' https://app.exemplo.com/cadastro#convite=codigo-bom '])(
    'sem link, pede o convite e aceita "%s"',
    async (pasted) => {
      const { user, container } = await renderSignUp();
      expect(screen.getByText('O cadastro é por convite.')).toBeVisible();
      expect(screen.getByRole('link', { name: 'Já tenho conta' })).toHaveAttribute(
        'href',
        '/entrar',
      );
      expect(screen.queryByLabelText(/^Senha/)).not.toBeInTheDocument();
      expect(await axe(container)).toHaveNoViolations();

      await user.click(screen.getByRole('button', { name: 'Usar convite' }));
      expect(await screen.findByText('Cole o código do convite.')).toBeVisible();

      await user.click(codeField());
      await user.paste(pasted);
      await user.click(screen.getByRole('button', { name: 'Usar convite' }));
      await screen.findByRole('form', { name: 'Criar conta' });
      await fill(user);
      await user.click(submit());
      await waitFor(() => expect(window.location.pathname).toBe('/bem-vindo'));
    },
  );

  it('recusado: explica, mantém o que foi digitado e aceita outro código', async () => {
    const { user, container } = await renderSignUp('/cadastro#convite=vencido');
    await fill(user);
    await user.click(submit());

    expect(await screen.findByRole('alert')).toHaveTextContent(REFUSED);
    await waitFor(() => expect(codeField()).toHaveFocus());
    expect(field('Nome')).toHaveValue('Bruno');
    expect(field('E-mail')).toHaveValue('bruno@exemplo.com');
    expect(field('Senha')).toHaveValue(PASSWORD);
    expect(await axe(container)).toHaveNoViolations();

    await user.click(submit());
    expect(await screen.findByText('Cole o código do convite.')).toBeVisible();

    await user.type(codeField(), 'codigo-bom');
    await user.click(submit());
    await waitFor(() => expect(window.location.pathname).toBe('/bem-vindo'));
  });

  it('modo closed: só a mensagem, mesmo com convite', async () => {
    db.registration.mode = 'closed';
    await renderSignUp('/cadastro#convite=codigo-bom');
    expect(await screen.findByText('O cadastro está fechado no momento.')).toBeVisible();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Já tenho conta' })).toBeVisible();
    expect(window.location.hash).toBe('');
  });

  it('falha ao ler o modo: mostra o formulário, e o servidor decide', async () => {
    server.use(
      http.get(apiUrl('/v1/auth/registration'), async () => {
        await delay(50);
        return errorResponse(500, 'INTERNAL');
      }),
    );
    const { user } = await renderSignUp();
    await fill(user);
    await user.click(submit());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'O cadastro é por convite. Cole o código abaixo para continuar.',
    );
    await user.type(codeField(), 'codigo-bom');
    await user.click(submit());
    await waitFor(() => expect(window.location.pathname).toBe('/bem-vindo'));
  });

  it('recusa sem convite: reler o modo não apaga o que foi digitado', async () => {
    let reads = 0;
    server.use(
      http.get(apiUrl('/v1/auth/registration'), async () => {
        await delay(20);
        reads += 1;
        return reads === 1 ? errorResponse(500, 'INTERNAL') : HttpResponse.json({ mode: 'invite' });
      }),
    );
    const { user } = await renderSignUp();
    await fill(user);
    await user.click(submit());
    expect(await screen.findByRole('alert')).toBeVisible();
    await waitFor(() => expect(reads).toBe(2));
    await act(() => delay(20));
    expect(codeField()).toBeVisible();
    expect(field('Nome')).toHaveValue('Bruno');
    expect(field('E-mail')).toHaveValue('bruno@exemplo.com');
  });

  it('abrir outro link de convite na mesma aba troca o código', async () => {
    const bodies = spyRegister();
    const { user } = await renderSignUp('/cadastro#convite=vencido');
    act(() => {
      window.location.hash = '#convite=codigo-bom';
    });
    await waitFor(() => expect(window.location.hash).toBe(''));
    await fill(user);
    await user.click(submit());
    await waitFor(() => expect(window.location.pathname).toBe('/bem-vindo'));
    expect(bodies).toEqual([expect.objectContaining({ invite_code: 'codigo-bom' })]);
  });
});
