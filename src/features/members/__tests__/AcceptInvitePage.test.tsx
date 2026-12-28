import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { accountsOnDevice, db, type DbInvitation } from '@/test/db';
import { mockId } from '@/test/factories';
import { apiUrl } from '@/test/handlers';
import { SEED, SEED_WS, SHARED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';
import type { InviteAccess } from '../types';

const TOKEN = 'convite-de-teste';
const LINK = `/convite#token=${TOKEN}`;
const PASSWORD = 'uma-senha-longa';

const stores: SessionStore[] = [];
beforeEach(() => {
  db.auth.signedIn = false;
});
afterEach(() => {
  stores.splice(0).forEach((store) => store.stop());
  server.events.removeAllListeners();
});

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

/** Convite para o espaço da Ana. */
function invite(email: string, access: InviteAccess = 'editor', extra: Partial<DbInvitation> = {}) {
  db.invitations = [
    {
      id: mockId('invitation', 9),
      workspace_id: SEED_WS,
      email,
      access,
      person_id: access === 'person' ? SEED.people.mother : null,
      invited_by: SEED.user,
      created_at: day(-1),
      expires_at: day(6),
      token: TOKEN,
      ...extra,
    },
  ];
}

/** Uma conta com o próprio espaço. */
function account(email: string, name = 'Caio') {
  const id = mockId('user', 40);
  const ws = mockId('workspace', 40);
  db.users.push({
    ...db.users[0]!,
    id,
    email,
    display_name: name,
    password: PASSWORD,
    email_verified_at: null,
  });
  db.workspaces.push({ id: ws, name: 'Espaço do Caio', currency: 'BRL', created_at: day(-30) });
  db.members.push({ workspace_id: ws, user_id: id, role: 'owner' });
  return id;
}
const signIn = (userId: string) => (db.auth = { signedIn: true, userId });

function renderAt(path: string) {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  const store = createSessionStore({ createChannel: () => hub.channel() });
  stores.push(store);
  return {
    user: userEvent.setup(),
    store,
    ...render(
      <StrictMode>
        <App sessionStore={store} />
      </StrictMode>,
    ),
  };
}

function countAccepts() {
  const spy = { calls: 0 };
  server.events.on('request:start', ({ request }) => {
    if (request.method === 'POST' && request.url === apiUrl(`/v1/invitations/${TOKEN}`)) {
      spy.calls += 1;
    }
  });
  return spy;
}

const path = () => window.location.pathname;
const heading = (name: string | RegExp) => screen.findByRole('heading', { name });
const button = (name: string) => screen.findByRole('button', { name });
const roleOf = (email: string) => {
  const user = db.users.find((u) => u.email === email);
  return db.members.find((m) => m.workspace_id === SEED_WS && m.user_id === user?.id)?.role;
};
const stored = () => JSON.stringify({ ...sessionStorage });

async function fillSignUp(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByRole('textbox', { name: /Nome/ }), 'Caio');
  await user.type(screen.getByLabelText(/^Senha/), PASSWORD);
  await user.type(screen.getByLabelText(/^Confirmar senha/), PASSWORD);
}

describe('/convite (FE-142)', () => {
  it('sem conta: cria com o e-mail do convite, aceita sozinho e abre o espaço', async () => {
    db.registration.mode = 'invite';
    invite('caio@exemplo.com');
    const accepts = countAccepts();
    const { user, store, container } = renderAt(LINK);

    expect(await heading('Ana convidou você')).toBeVisible();
    expect(screen.getByText(/^Você vai ver os gastos.*Minhas finanças/)).toBeVisible();
    expect(window.location.href).not.toContain(TOKEN);
    const email = screen.getByRole('textbox', { name: /E-mail/ });
    expect(email).toHaveValue('caio@exemplo.com');
    expect(email).toHaveAttribute('readonly');
    expect(await axe(container)).toHaveNoViolations();

    await fillSignUp(user);
    await user.click(await button('Criar conta'));

    await waitFor(() => expect(path()).toMatch(/^\/ciclos\//));
    expect(store.getState().workspaceId).toBe(SEED_WS);
    expect(roleOf('caio@exemplo.com')).toBe('editor');
    expect(accepts.calls).toBe(1);
    expect(stored()).not.toContain(TOKEN);
    expect(
      await screen.findByText('Pronto. O espaço “Minhas finanças” já está na sua conta.'),
    ).toBeVisible();
    expect(screen.queryByText(/^Confirme seu e-mail/)).not.toBeInTheDocument();
  });

  it('recarregar no meio do cadastro não perde o convite', async () => {
    invite('caio@exemplo.com');
    const { unmount } = renderAt(LINK);
    await heading('Crie sua conta para aceitar');
    unmount();

    const { user } = renderAt('/convite');
    await fillSignUp(user);
    await user.click(await button('Criar conta'));
    await waitFor(() => expect(path()).toMatch(/^\/ciclos\//));
    expect(roleOf('caio@exemplo.com')).toBe('editor');
  });

  it('com conta, sem login: entra com o e-mail já preenchido, volta e aceita', async () => {
    account('caio@exemplo.com');
    invite('caio@exemplo.com', 'viewer');
    const { user, store } = renderAt(LINK);
    await user.click(await screen.findByRole('link', { name: 'Entrar para aceitar' }));

    expect(await screen.findByRole('textbox', { name: /E-mail/ })).toHaveValue('caio@exemplo.com');
    await user.type(screen.getByLabelText(/^Senha/), PASSWORD);
    await user.click(await button('Entrar'));

    await waitFor(() => expect(path()).toMatch(/^\/ciclos\//));
    expect(store.getState()).toMatchObject({ workspaceId: SEED_WS, role: 'viewer' });
  });

  it('logado com o e-mail do convite: mostra o convite e só aceita com o botão', async () => {
    signIn(account('caio@exemplo.com'));
    invite('caio@exemplo.com');
    const accepts = countAccepts();
    const { user, store } = renderAt(LINK);

    await user.click(await button('Aceitar convite'));
    await waitFor(() => expect(store.getState().workspaceId).toBe(SEED_WS));
    expect(accepts.calls).toBe(1);
  });

  it('logado com outro e-mail: cria a conta do convite, e a aberta continua logada', async () => {
    signIn(SEED.user);
    invite('caio@exemplo.com');
    const accepts = countAccepts();
    const { user, store } = renderAt(LINK);

    expect(await heading('Este convite é para outro e-mail')).toBeVisible();
    expect(screen.getByText(/Você entrou como ana@exemplo.com/)).toBeVisible();
    await user.click(await button('Criar conta com esse e-mail'));

    expect(await heading('Crie sua conta para aceitar')).toBeVisible();
    expect(accepts.calls).toBe(0);
    await waitFor(() => expect(stored()).toContain(TOKEN));

    await fillSignUp(user);
    await user.click(await button('Criar conta'));
    await waitFor(() => expect(store.getState().workspaceId).toBe(SEED_WS));
    expect(store.getState().user?.email).toBe('caio@exemplo.com');
    expect(accountsOnDevice()).toContain(SEED.user);
  });

  it('logado com outro e-mail, e o do convite já tem conta: entra com ela e aceita', async () => {
    signIn(SEED.user);
    invite('caio@exemplo.com');
    const caio = account('caio@exemplo.com');
    const { user, store } = renderAt(LINK);
    await user.click(await screen.findByRole('link', { name: 'Entrar com esse e-mail' }));

    expect(await heading('Usar outra conta')).toBeVisible();
    expect(screen.getByLabelText(/^E-mail/)).toHaveValue('caio@exemplo.com');
    await user.type(screen.getByLabelText(/^Senha/), PASSWORD);
    await user.click(await button('Entrar'));
    await waitFor(() => expect(store.getState().workspaceId).toBe(SEED_WS));
    expect(store.getState().user?.id).toBe(caio);
    expect(accountsOnDevice()).toEqual([caio, SEED.user]);
  });

  it('a conta do convite já está neste aparelho: troca para ela e aceita', async () => {
    const caio = account('caio@exemplo.com');
    signIn(SEED.user);
    db.auth.others = [caio];
    invite('caio@exemplo.com');
    const { user, store } = renderAt(LINK);
    await user.click(await screen.findByRole('link', { name: 'Abrir a conta de Caio' }));
    await waitFor(() => expect(store.getState().user?.id).toBe(caio));
    await waitFor(() => expect(store.getState().workspaceId).toBe(SEED_WS));
  });

  it('acesso só ao que deve: vai para "O que devo", sem virar membro', async () => {
    signIn(account('caio@exemplo.com'));
    invite('caio@exemplo.com', 'person');
    const { user } = renderAt(LINK);

    expect(await screen.findByText(/^Você vai ver a sua parte nas compras/)).toBeVisible();
    await user.click(await button('Aceitar convite'));
    await waitFor(() => expect(path()).toBe('/o-que-devo'));
    expect(roleOf('caio@exemplo.com')).toBeUndefined();
    expect(db.personLinks).toContainEqual({
      person_id: SEED.people.mother,
      user_id: mockId('user', 40),
    });
  });

  it('espaço ainda sem ciclos: quem foi convidado não passa pelo primeiro acesso dele', async () => {
    signIn(account('caio@exemplo.com'));
    invite('caio@exemplo.com', 'editor', { workspace_id: SHARED_WS });
    const { user } = renderAt(LINK);
    await user.click(await button('Aceitar convite'));
    await waitFor(() => expect(path()).toBe('/ciclos'));
  });

  it('aceitar de novo pelo mesmo link abre o espaço', async () => {
    const id = account('caio@exemplo.com');
    signIn(id);
    db.members.push({ workspace_id: SEED_WS, user_id: id, role: 'editor' });
    invite('caio@exemplo.com', 'editor', { accepted_by: id });
    const { store } = renderAt(LINK);
    await waitFor(() => expect(path()).toMatch(/^\/ciclos\//));
    expect(store.getState().workspaceId).toBe(SEED_WS);
  });

  it.each([
    ['vencido', { expires_at: day(-1) }],
    ['cancelado', { token: 'outro' }],
    ['usado por outra pessoa', { accepted_by: SEED.user }],
  ])('convite %s: explica e pede outro', async (_, extra) => {
    invite('caio@exemplo.com', 'editor', extra);
    const { container, unmount } = renderAt(LINK);
    expect(await heading('Este convite não vale mais')).toHaveFocus();
    expect(await screen.findByRole('link', { name: 'Já aceitei. Entrar' })).toBeVisible();
    expect(await axe(container)).toHaveNoViolations();
    unmount();

    signIn(account('caio@exemplo.com'));
    renderAt(LINK);
    expect(await heading('Este convite não vale mais')).toBeVisible();
    expect(await screen.findByRole('link', { name: 'Abrir o app' })).toBeVisible();
  });

  it('o convite deixa de valer durante o cadastro: explica', async () => {
    db.registration.mode = 'invite';
    invite('caio@exemplo.com');
    const { user } = renderAt(LINK);
    await fillSignUp(user);
    db.invitations = [];
    await user.click(await button('Criar conta'));
    expect(await heading('Este convite não vale mais')).toBeVisible();
  });

  it('falha ao aceitar: mostra o erro e deixa tentar de novo', async () => {
    signIn(account('caio@exemplo.com'));
    invite('caio@exemplo.com');
    server.use(
      http.post(
        apiUrl(`/v1/invitations/${TOKEN}`),
        () => HttpResponse.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 500 }),
        { once: true },
      ),
    );
    const { user, store } = renderAt(LINK);
    await user.click(await button('Aceitar convite'));
    expect(await screen.findByRole('alert')).toBeVisible();
    await user.click(await button('Aceitar convite'));
    await waitFor(() => expect(store.getState().workspaceId).toBe(SEED_WS));
  });

  it('sem o link: diz para abrir o do e-mail', async () => {
    renderAt('/convite');
    expect(await heading('Abra o link do convite')).toBeVisible();
  });
});
