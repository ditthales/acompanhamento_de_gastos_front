import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { clearAppStorage } from '@/lib/storage';
import { db } from '@/test/db';
import { apiUrl, errorResponse, mockMe } from '@/test/handlers';
import { mockId } from '@/test/factories';
import { SEED_PASSWORD } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';
import { closeInvite } from '../lib/invite';

/** O aparelho: o que ele tem e o que a pessoa faz na janela do sistema. */
const device = vi.hoisted(() => ({
  biometrics: true,
  autofill: false,
  register: vi.fn(),
  /** A janela aberta pelo botão. */
  authenticate: vi.fn(),
  /** A sugestão no campo, que espera até a pessoa escolher. */
  suggest: vi.fn(),
  cancel: vi.fn(),
}));
vi.mock('@simplewebauthn/browser', () => ({
  platformAuthenticatorIsAvailable: () => Promise.resolve(device.biometrics),
  browserSupportsWebAuthnAutofill: () => Promise.resolve(device.autofill),
  startRegistration: device.register,
  startAuthentication: (options: { useBrowserAutofill?: boolean }): unknown =>
    options.useBrowserAutofill ? device.suggest(options) : device.authenticate(options),
  WebAuthnAbortService: { cancelCeremony: device.cancel },
}));

const credential = { id: 'chave-1' };
const dismissed = () => new DOMException('x', 'NotAllowedError');
let stores: SessionStore[] = [];

beforeEach(() => {
  Object.assign(device, { biometrics: true, autofill: false });
  device.register.mockReset().mockResolvedValue(credential);
  device.authenticate.mockReset().mockResolvedValue(credential);
  device.suggest.mockReset().mockReturnValue(new Promise(() => undefined));
  device.cancel.mockReset();
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('(iPhone; CPU) Safari/605');
});
afterEach(() => {
  stores.forEach((store) => store.stop());
  stores = [];
  closeInvite();
  clearAppStorage();
  localStorage.clear();
});

function openApp(path: string) {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  const store = createSessionStore({ createChannel: () => hub.channel() });
  stores.push(store);
  const view = render(<App sessionStore={store} queryClient={createQueryClient()} />);
  return { store, user: userEvent.setup(), ...view };
}
function hasKey(name = 'iPhone', overrides = {}) {
  db.passkeys.push({
    id: mockId('passkey', db.passkeys.length + 1),
    user_id: mockMe.id,
    credential_id: 'chave-1',
    name,
    created_at: '2026-12-01T12:00:00Z',
    last_used_at: null,
    ...overrides,
  });
}
const SIGN_IN = 'Entrar com Face ID ou Touch ID';
const section = () => screen.findByRole('region', { name: SIGN_IN });

describe('Entrar com a chave de acesso (FE-160)', () => {
  beforeEach(() => {
    db.auth.signedIn = false;
    hasKey();
  });

  it('um toque entra, no mesmo destino do login com senha', async () => {
    const { user, container } = openApp('/entrar?next=%2Fpessoas');
    const button = await screen.findByRole('button', { name: SIGN_IN });
    expect(await axe(container)).toHaveNoViolations();
    await user.click(button);
    expect(await screen.findByRole('heading', { name: 'Pessoas' })).toBeVisible();
    expect(device.authenticate).toHaveBeenCalledWith({
      optionsJSON: expect.objectContaining({ challenge: 'ZGVzYWZpbw' }) as unknown,
    });
  });

  it('cancelar não é erro, e a tela volta como estava', async () => {
    device.authenticate.mockRejectedValueOnce(dismissed());
    const { user } = openApp('/entrar');
    await user.type(await screen.findByRole('textbox', { name: /E-mail/ }), 'ana@exemplo.com');
    const button = await screen.findByRole('button', { name: SIGN_IN });
    await user.click(button);
    await waitFor(() => expect(button).toBeEnabled());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /E-mail/ })).toHaveValue('ana@exemplo.com');
  });

  it('chave apagada no servidor: manda entrar com a senha, e a próxima usa outro desafio', async () => {
    db.passkeys = [];
    let asked = 0;
    server.events.on('request:start', ({ request }) => {
      if (request.url === apiUrl('/v1/auth/passkey/options')) asked += 1;
    });
    const { user } = openApp('/entrar');
    await user.click(await screen.findByRole('button', { name: SIGN_IN }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Esta chave não vale mais. Entre com a senha.',
    );
    await waitFor(() => expect(asked).toBe(2));
    server.events.removeAllListeners();
  });

  it('muitas tentativas com a chave: avisa, e a senha continua valendo', async () => {
    server.use(
      http.post(apiUrl('/v1/auth/passkey/login'), () => {
        const res = errorResponse(429, 'RATE_LIMITED');
        res.headers.set('Retry-After', '60');
        return res;
      }),
    );
    const { user } = openApp('/entrar');
    await user.click(await screen.findByRole('button', { name: SIGN_IN }));
    expect(
      await screen.findByText('Muitas tentativas. Tente de novo em alguns minutos.'),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeEnabled();
  });

  it('o campo de e-mail sugere a chave, e escolher entra', async () => {
    device.autofill = true;
    let choose: (value: unknown) => void = () => undefined;
    device.suggest.mockReturnValue(new Promise((resolve) => (choose = resolve)));
    openApp('/entrar?next=%2Fpessoas');
    await waitFor(() => expect(device.suggest).toHaveBeenCalled());
    expect(screen.getByRole('textbox', { name: /E-mail/ })).toHaveAttribute(
      'autocomplete',
      'username webauthn',
    );
    act(() => choose(credential));
    expect(await screen.findByRole('heading', { name: 'Pessoas' })).toBeVisible();
  });

  it('o botão não é cancelado pela sugestão, que volta depois; sair da tela a cancela', async () => {
    device.autofill = true;
    let dismiss: (error: DOMException) => void = () => undefined;
    device.authenticate.mockReturnValue(new Promise((_, reject) => (dismiss = reject)));
    const { user } = openApp('/entrar');
    await waitFor(() => expect(device.suggest).toHaveBeenCalledTimes(1));
    await user.click(await screen.findByRole('button', { name: SIGN_IN }));
    await waitFor(() => expect(device.authenticate).toHaveBeenCalled());
    expect(device.cancel).not.toHaveBeenCalled();
    act(() => dismiss(dismissed()));
    await waitFor(() => expect(device.suggest).toHaveBeenCalledTimes(2));
    await user.click(screen.getByRole('link', { name: 'Criar conta' }));
    await waitFor(() => expect(device.cancel).toHaveBeenCalledOnce());
  });

  it('sem biometria nem sugestão, a tela é a de antes', async () => {
    device.biometrics = false;
    openApp('/entrar');
    await screen.findByRole('heading', { name: 'Entrar' });
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(screen.queryByRole('button', { name: /Entrar com/ })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /E-mail/ })).toHaveAttribute(
      'autocomplete',
      'email',
    );
  });
});

describe('Configurações › chaves de acesso', () => {
  it('cria com a senha e o nome do aparelho, renomeia e apaga', async () => {
    const { user } = openApp('/configuracoes');
    await user.click(
      within(await section()).getByRole('button', { name: 'Criar chave neste aparelho' }),
    );
    const dialog = await screen.findByRole('dialog', { name: SIGN_IN });
    expect(within(dialog).getByRole('textbox', { name: /Nome da chave/ })).toHaveValue('iPhone');
    const password = within(dialog).getByLabelText(/^Senha atual/, { selector: 'input' });
    await user.type(password, 'errada-mesmo');
    await user.click(within(dialog).getByRole('button', { name: 'Criar chave' }));
    await waitFor(() => expect(password).toBeInvalid());
    expect(device.register).not.toHaveBeenCalled();
    await user.clear(password);
    await user.type(password, SEED_PASSWORD);
    await user.click(within(dialog).getByRole('button', { name: 'Criar chave' }));
    const list = await screen.findByRole('list', { name: 'Chaves de acesso' });
    expect(list).toHaveTextContent(/iPhoneCriada em \d{2}\/\d{2}\/\d{4}Ainda não usada/);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await axe(await section())).toHaveNoViolations();
    expect(JSON.stringify({ ...localStorage })).not.toContain('chave-1');

    await user.click(screen.getByRole('button', { name: 'Renomear iPhone' }));
    const name = await screen.findByRole('textbox', { name: /Nome da chave/ });
    await user.clear(name);
    await user.type(name, 'Celular da Ana{Enter}');
    await user.click(await screen.findByRole('button', { name: 'Apagar Celular da Ana' }));
    const confirm = await screen.findByRole('dialog', { name: 'Apagar a chave Celular da Ana?' });
    expect(confirm).toHaveTextContent('apague também no app Senhas');
    await user.click(within(confirm).getByRole('button', { name: 'Apagar' }));
    await waitFor(() => expect(db.passkeys).toEqual([]));
    await waitFor(() =>
      expect(screen.queryByRole('list', { name: 'Chaves de acesso' })).toBeNull(),
    );
  });

  it('cancelar a janela do sistema deixa o diálogo como estava; chave repetida avisa', async () => {
    device.register.mockRejectedValueOnce(dismissed());
    const { user } = openApp('/configuracoes');
    await user.click(
      within(await section()).getByRole('button', { name: 'Criar chave neste aparelho' }),
    );
    const dialog = await screen.findByRole('dialog', { name: SIGN_IN });
    const password = within(dialog).getByLabelText(/^Senha atual/, { selector: 'input' });
    await user.type(password, SEED_PASSWORD);
    const submit = within(dialog).getByRole('button', { name: 'Criar chave' });
    await user.click(submit);
    await waitFor(() => expect(device.register).toHaveBeenCalledOnce());
    await waitFor(() => expect(submit).toBeEnabled());
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    expect(password).toHaveValue(SEED_PASSWORD);

    device.register.mockRejectedValueOnce(new DOMException('x', 'InvalidStateError'));
    await user.click(submit);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Este aparelho já tem uma chave desta conta.',
    );
    expect(db.passkeys).toEqual([]);
  });

  it('sem biometria, só quem já tem chaves vê a seção, para apagar a de um aparelho perdido', async () => {
    device.biometrics = false;
    hasKey('Telefone antigo');
    openApp('/configuracoes');
    const region = await section();
    expect(within(region).getByRole('button', { name: 'Apagar Telefone antigo' })).toBeVisible();
    expect(
      within(region).queryByRole('button', { name: 'Criar chave neste aparelho' }),
    ).not.toBeInTheDocument();
  });

  it('sem biometria e sem chaves, ou na demonstração, nada aparece', async () => {
    device.biometrics = false;
    openApp('/configuracoes');
    await screen.findByRole('region', { name: 'Senha' });
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
    expect(screen.queryByRole('region', { name: SIGN_IN })).not.toBeInTheDocument();
  });
});

describe('Convite depois de entrar com a senha', () => {
  const TITLE = 'Da próxima vez, entre com Face ID ou Touch ID';
  async function signInWithPassword() {
    db.auth.signedIn = false;
    const app = openApp('/entrar');
    await app.user.type(await screen.findByRole('textbox', { name: /E-mail/ }), 'ana@exemplo.com');
    await app.user.type(screen.getByLabelText(/^Senha/, { selector: 'input' }), SEED_PASSWORD);
    await app.user.click(screen.getByRole('button', { name: 'Entrar' }));
    await screen.findByRole('region', { name: 'Checklist' });
    return app;
  }

  it('aparece, cria a chave dali e some', async () => {
    const { user } = await signInWithPassword();
    const invite = await screen.findByRole('region', { name: TITLE });
    await user.click(within(invite).getByRole('button', { name: 'Criar chave' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(
      within(dialog).getByLabelText(/^Senha atual/, { selector: 'input' }),
      SEED_PASSWORD,
    );
    await user.click(within(dialog).getByRole('button', { name: 'Criar chave' }));
    await waitFor(() => expect(db.passkeys).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole('region', { name: TITLE })).toBeNull());
  });

  it('não volta na entrada seguinte, mesmo depois de sair', async () => {
    const first = await signInWithPassword();
    await screen.findByRole('region', { name: TITLE });
    await act(() => first.store.logout());
    closeInvite();
    first.unmount();
    await signInWithPassword();
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
    expect(screen.queryByRole('region', { name: TITLE })).not.toBeInTheDocument();
  });

  it('quem já tem chave, ou já estava com a sessão aberta, não o vê', async () => {
    hasKey();
    await signInWithPassword();
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
    expect(screen.queryByRole('region', { name: TITLE })).not.toBeInTheDocument();
  });

  it('sem resposta sobre as chaves, não insiste', async () => {
    server.use(http.get(apiUrl('/v1/me/passkeys'), () => HttpResponse.error()));
    await signInWithPassword();
    expect(screen.queryByRole('region', { name: TITLE })).not.toBeInTheDocument();
  });
});
