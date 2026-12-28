import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { previousPage } from '@/lib/history-trail';
import { accountsOnDevice, db, endSession } from '@/test/db';
import { mockId } from '@/test/factories';
import { apiUrl, errorResponse } from '@/test/handlers';
import { SEED, SEED_PASSWORD } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub, userQueries } from '@/test/session';
import { createSessionStore, type SessionStore } from '../session-store';

const ANA = SEED.user;
const BIA = mockId('user', 2);
const CYCLE = `/ciclos/${SEED.cycles.open}`;

let store: SessionStore;
beforeEach(() => {
  db.auth = { signedIn: true, userId: ANA, others: [BIA] };
});
afterEach(() => {
  store.stop();
  vi.restoreAllMocks();
});

function openApp(path = CYCLE) {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const queryClient = createQueryClient();
  return {
    user: userEvent.setup(),
    queryClient,
    ...render(<App sessionStore={store} queryClient={queryClient} />),
  };
}
type User = ReturnType<typeof userEvent.setup>;
const path = () => window.location.pathname + window.location.search;
const heading = (name: string) => screen.findByRole('heading', { name });
const openAccount = () => store.getState().user?.id;
const avatar = (name: string, several = true) =>
  screen.findByRole('button', { name: `Conta de ${name}${several ? '. Trocar de conta' : ''}` });

async function openMenu(user: User, name = 'Ana', several = true) {
  await user.click(await avatar(name, several));
  return screen.findByRole('menu');
}
/** O sentinela do foco do Mantine não é do app (veja `SignOut.test.tsx`). */
const checkA11y = async () =>
  expect(
    await axe(document.body, { rules: { 'aria-required-children': { enabled: false } } }),
  ).toHaveNoViolations();

/** Quatro contas além da Ana: o máximo. */
function fillDevice() {
  const extra = [51, 52, 53].map((n) => {
    const id = mockId('user', n);
    db.users.push({
      ...db.users[1]!,
      id,
      email: `conta-${n}@exemplo.com`,
      display_name: `Conta ${n}`,
    });
    return id;
  });
  db.auth.others = [BIA, ...extra];
}

describe('menu da inicial com várias contas (FE-173)', () => {
  it('a aberta vem primeiro, marcada; tocar em outra abre, em dois toques', async () => {
    const { user, queryClient } = openApp();
    await heading('dez-26-jan-27');
    const menu = await openMenu(user);
    const list = within(menu).getByRole('group', { name: 'Contas neste aparelho' });
    const items = within(list).getAllByRole('menuitem');
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringContaining('ana@exemplo.com'),
      expect.stringContaining('bia@exemplo.com'),
    ]);
    expect(items[0]).toHaveAttribute('aria-current', 'true');
    expect(items[1]).not.toHaveAttribute('aria-current');
    await checkA11y();

    const mine = `["ws","${store.getState().workspaceId}"`;
    await user.click(items[1]!);
    expect(await avatar('Bia')).toBeVisible();
    expect(openAccount()).toBe(BIA);
    expect(path()).not.toContain(SEED.cycles.open);
    expect(
      userQueries(queryClient).filter((query) => query.queryHash.startsWith(mine)),
    ).toHaveLength(0);
    // "Voltar" não leva às telas da Ana.
    expect(previousPage(window.location.pathname)).toBeNull();
  });

  it('pelo teclado: seta até a outra conta e Enter', async () => {
    const { user } = openApp();
    await heading('dez-26-jan-27');
    act(() => void screen.getByRole('button', { name: /^Conta de Ana/ }).focus());
    await avatar('Ana');
    await user.keyboard('{Enter}');
    await screen.findByRole('menu');
    // A primeira seta leva à conta aberta; a segunda, à outra.
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: /Bia/ })).toHaveFocus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(openAccount()).toBe(BIA));
  });

  it('uma conta só: o menu ganha apenas "Adicionar outra conta"', async () => {
    db.auth.others = [];
    const { user } = openApp();
    const menu = await openMenu(user, 'Ana', false);
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((i) => i.textContent),
    ).toEqual(['Adicionar outra conta', 'Configurações', 'Sair']);
  });

  it('com 5 contas, explica o limite no lugar de "Adicionar"', async () => {
    fillDevice();
    const { user } = openApp();
    const menu = await openMenu(user);
    expect(within(menu).getByText(/^São 5 contas, o máximo/)).toBeVisible();
    expect(within(menu).queryByRole('menuitem', { name: 'Adicionar outra conta' })).toBeNull();
    await checkA11y();
  });

  it('com um diálogo aberto, pergunta antes', async () => {
    const { user } = openApp(`${CYCLE}?dialog=lancamento`);
    await screen.findByRole('dialog');
    // O menu fica atrás do diálogo.
    await user.click(await screen.findByLabelText(/^Conta de Ana\. Trocar/));
    await user.click(await screen.findByText('bia@exemplo.com'));
    const ask = await screen.findByRole('dialog', { name: 'Trocar de conta sem salvar?' });
    expect(openAccount()).toBe(ANA);
    await user.click(within(ask).getByRole('button', { name: 'Trocar sem salvar' }));
    await waitFor(() => expect(openAccount()).toBe(BIA));
  });

  it('sem resposta do servidor: avisa e continua onde estava', async () => {
    const { user } = openApp();
    const menu = await openMenu(user);
    server.use(http.post(apiUrl('/v1/auth/refresh'), () => HttpResponse.error()));
    await user.click(within(menu).getByRole('menuitem', { name: /Bia/ }));
    expect(await screen.findByText(/^A conta de Bia não abriu\./)).toBeVisible();
    await waitFor(() => expect(path()).toBe(CYCLE));
    expect(openAccount()).toBe(ANA);
  });

  it('a sessão da outra acabou: pede a senha dela, com o e-mail preenchido, e a Ana continua', async () => {
    const { user } = openApp();
    const menu = await openMenu(user);
    endSession(BIA);
    await user.click(within(menu).getByRole('menuitem', { name: /Bia/ }));
    expect(await screen.findByText(/^Entre de novo como Bia\./)).toBeVisible();
    expect(screen.getByLabelText(/^E-mail/)).toHaveValue('bia@exemplo.com');
    expect(openAccount()).toBe(ANA);
    await user.click(screen.getByRole('link', { name: 'Voltar para Ana' }));
    expect(await heading('dez-26-jan-27')).toBeVisible();
  });
});

describe('sair com várias contas', () => {
  it('"Sair de Ana" leva a "Continuar como", sem entrar sozinho', async () => {
    const { user, container } = openApp();
    const menu = await openMenu(user);
    await user.click(within(menu).getByRole('menuitem', { name: 'Sair de Ana' }));

    expect(await heading('Continuar como')).toBeVisible();
    expect(store.getState().status).toBe('anonymous');
    expect(accountsOnDevice()).toEqual([BIA]);
    expect(path()).toBe('/entrar');
    expect(await axe(container)).toHaveNoViolations();
    expect(screen.getByLabelText(/^Senha/)).toBeVisible();

    const list = screen.getByRole('list', { name: 'Continuar como' });
    await user.click(within(list).getByRole('link', { name: /Bia/ }));
    expect(await avatar('Bia', false)).toBeVisible();
  });

  it('"Sair de todas as contas" confirma e encerra todas', async () => {
    const { user } = openApp();
    const menu = await openMenu(user);
    await user.click(within(menu).getByRole('menuitem', { name: 'Sair de todas as contas' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sair de todas as contas?' });
    expect(dialog).toHaveTextContent('As 2 contas saem deste aparelho');
    expect(accountsOnDevice()).toHaveLength(2);
    await user.click(within(dialog).getByRole('button', { name: 'Sair de todas' }));
    expect(await heading('Entrar')).toBeVisible();
    expect(accountsOnDevice()).toEqual([]);
    expect(screen.queryByRole('list', { name: 'Continuar como' })).toBeNull();
  });
});

describe('adicionar outra conta', () => {
  beforeEach(() => {
    db.auth = { signedIn: true, userId: ANA };
  });
  const signIn = async (user: User, email: string) => {
    await user.type(await screen.findByLabelText(/^E-mail/), email);
    await user.type(screen.getByLabelText(/^Senha/), SEED_PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Entrar' }));
  };

  it('do menu: entra com a Bia, e a Ana continua no aparelho', async () => {
    const { user, container } = openApp();
    const menu = await openMenu(user, 'Ana', false);
    await user.click(within(menu).getByRole('menuitem', { name: 'Adicionar outra conta' }));
    expect(await heading('Adicionar conta')).toBeVisible();
    expect(screen.getByText('A conta de Ana continua aberta neste aparelho.')).toBeVisible();
    expect(await axe(container)).toHaveNoViolations();

    await signIn(user, 'bia@exemplo.com');
    expect(await avatar('Bia')).toBeVisible();
    expect(openAccount()).toBe(BIA);
    expect(accountsOnDevice()).toEqual([BIA, ANA]);
  });

  it('entrar com a conta que já estava aberta só volta para ela', async () => {
    const { user } = openApp('/entrar?adicionar=1');
    await heading('Adicionar conta');
    await signIn(user, 'ana@exemplo.com');
    expect(await heading('dez-26-jan-27')).toBeVisible();
    expect(accountsOnDevice()).toEqual([ANA]);
  });

  it('sem conta aberta, é a tela de entrar comum, e quem entra segue para o app', async () => {
    db.auth.signedIn = false;
    const { user } = openApp('/entrar?adicionar=1');
    expect(await heading('Entrar')).toBeVisible();
    await signIn(user, 'ana@exemplo.com');
    expect(await heading('dez-26-jan-27')).toBeVisible();
  });

  it('criar conta segue no mesmo modo e leva ao primeiro acesso da conta nova', async () => {
    const { user } = openApp('/entrar?adicionar=1');
    await user.click(await screen.findByRole('link', { name: 'Criar conta' }));
    expect(await heading('Criar conta')).toBeVisible();
    expect(path()).toBe('/cadastro?adicionar=1');
    expect(screen.getByRole('link', { name: 'Voltar para Ana' })).toBeVisible();
    await user.type(screen.getByLabelText(/^Nome/), 'Caio');
    await user.type(screen.getByLabelText(/^E-mail/), 'caio@exemplo.com');
    await user.type(screen.getByLabelText(/^Senha/), 'uma-senha-longa');
    await user.type(screen.getByLabelText(/^Confirmar senha/), 'uma-senha-longa');
    await user.click(screen.getByRole('button', { name: 'Criar conta' }));
    await waitFor(() => expect(path()).toBe('/bem-vindo'));
    expect(store.getState().user?.display_name).toBe('Caio');
    expect(accountsOnDevice()).toContain(ANA);
  });

  it('aparelho cheio: diz o limite', async () => {
    fillDevice();
    db.users.push({ ...db.users[1]!, id: mockId('user', 60), email: 'sexta@exemplo.com' });
    const { user } = openApp('/entrar?adicionar=1');
    await signIn(user, 'sexta@exemplo.com');
    expect(await screen.findByText(/^Este aparelho já tem 5 contas\./)).toBeVisible();
    expect(openAccount()).toBe(ANA);
  });
});

describe('/trocar-conta', () => {
  it('leva ao endereço pedido, só se for do app', async () => {
    openApp(`/trocar-conta/${BIA}?next=${encodeURIComponent('/configuracoes')}`);
    await waitFor(() => expect(path()).toBe('/configuracoes'));
    expect(openAccount()).toBe(BIA);
  });

  it('endereço de fora vira o início da conta', async () => {
    openApp(`/trocar-conta/${BIA}?next=${encodeURIComponent('//site-malicioso')}`);
    await waitFor(() => expect(openAccount()).toBe(BIA));
    await waitFor(() => expect(path()).not.toContain('trocar-conta'));
    expect(window.location.host).toBe('localhost:3000');
  });

  it('a lista que falha não impede de entrar com a senha', async () => {
    db.auth = { signedIn: true, userId: ANA };
    localStorage.setItem('gastos:account', '""');
    server.use(http.get(apiUrl('/v1/auth/accounts'), () => errorResponse(500, 'INTERNAL')));
    openApp('/entrar');
    expect(await screen.findByLabelText(/^Senha/)).toBeVisible();
  });
});
