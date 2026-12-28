import { screen, waitFor, within } from '@testing-library/react';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { QueryClient } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createQueryClient } from '@/api/query-client';
import { keys } from '@/api/keys';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { apiUrl } from '@/test/handlers';
import { db, workspacesOf } from '@/test/db';
import { mockMe, SEED, SEED_PASSWORD, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub, userQueries } from '@/test/session';
import { timezoneOptions } from '../schemas';

let store: SessionStore;
afterEach(() => {
  store.stop();
  localStorage.clear();
});

async function renderSettings() {
  window.history.replaceState(null, '', '/configuracoes');
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const queryClient: QueryClient = createQueryClient();
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={queryClient} />);
  await screen.findByRole('heading', { name: 'Configurações', level: 1 });
  const profile = await screen.findByRole('form', { name: 'Perfil' });
  await waitFor(() => expect(within(profile).getByLabelText(/^Nome/)).toHaveValue('Ana'));
  return { user, hub, queryClient, profile, ...utils };
}

/** Grava o corpo de cada `PATCH /v1/me` e deixa o mock padrão responder. */
function spyPatchMe() {
  const bodies: unknown[] = [];
  server.events.on('request:start', ({ request }) => {
    if (request.method === 'PATCH' && new URL(request.url).pathname === '/v1/me') {
      void request
        .clone()
        .json()
        .then((body: unknown) => bodies.push(body));
    }
  });
  return bodies;
}

afterEach(() => server.events.removeAllListeners());

describe('Perfil (FE-013)', () => {
  it('mostra nome, e-mail só para leitura e fuso, sem violações de acessibilidade', async () => {
    const { profile, container } = await renderSettings();
    expect(within(profile).getByLabelText(/^E-mail/)).toHaveValue('ana@exemplo.com');
    expect(within(profile).getByLabelText(/^E-mail/)).toHaveAttribute('readonly');
    expect(within(profile).getByRole('combobox', { name: /Fuso horário/ })).toHaveValue(
      'America/Sao_Paulo',
    );
    expect(screen.getByText('Ana (eu)')).toBeVisible();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('salvar nome chama PATCH só com display_name e atualiza o cabeçalho e a pessoa "eu"', async () => {
    const bodies = spyPatchMe();
    const { user, profile, queryClient } = await renderSettings();
    queryClient.setQueryData(keys.people(SEED_WS), { items: [] });

    const name = within(profile).getByLabelText(/^Nome/);
    await user.clear(name);
    await user.type(name, 'Ana Souza');
    // A prévia de como o nome aparece nos gastos divididos acompanha a digitação.
    expect(screen.getByText('Ana Souza (eu)')).toBeVisible();
    await user.click(within(profile).getByRole('button', { name: 'Salvar alterações' }));

    expect(await screen.findByText('Perfil salvo.')).toBeVisible();
    expect(bodies).toEqual([{ display_name: 'Ana Souza' }]);
    // Cabeçalho (menu do usuário) com o nome novo.
    expect(screen.getByRole('button', { name: 'Conta de Ana Souza' })).toBeVisible();
    expect(store.getState().user?.display_name).toBe('Ana Souza');
    // A lista de pessoas foi invalidada e o "eu" já tem o nome novo no servidor.
    expect(queryClient.getQueryState(keys.people(SEED_WS))?.isInvalidated).toBe(true);
    expect(db.people.find((p) => p.id === SEED.people.self)?.name).toBe('Ana Souza');
  });

  it('trocar só o fuso envia só timezone', async () => {
    const bodies = spyPatchMe();
    const { user, profile } = await renderSettings();

    const zone = within(profile).getByRole('combobox', { name: /Fuso horário/ });
    await user.click(zone);
    await user.clear(zone);
    await user.type(zone, 'Manaus');
    await user.click(await screen.findByRole('option', { name: 'America/Manaus' }));
    await user.click(within(profile).getByRole('button', { name: 'Salvar alterações' }));

    await waitFor(() => expect(bodies).toEqual([{ timezone: 'America/Manaus' }]));
    expect(store.getState().user?.timezone).toBe('America/Manaus');
  });

  it('nome vazio não envia', async () => {
    const bodies = spyPatchMe();
    const { user, profile } = await renderSettings();
    await user.clear(within(profile).getByLabelText(/^Nome/));
    await user.click(within(profile).getByRole('button', { name: 'Salvar alterações' }));
    expect(await within(profile).findByText('Use de 1 a 80 caracteres.')).toBeVisible();
    expect(bodies).toEqual([]);
  });

  it('erro ao carregar /v1/me mostra "tentar de novo"', async () => {
    let calls = 0;
    server.use(
      http.get(apiUrl('/v1/me'), () => {
        calls += 1;
        // A primeira chamada é a do boot da sessão; a da tela falha.
        if (calls === 1) return undefined;
        return HttpResponse.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 500 });
      }),
    );
    window.history.replaceState(null, '', '/configuracoes');
    const hub = createChannelHub();
    store = createSessionStore({ createChannel: () => hub.channel() });
    render(<App sessionStore={store} queryClient={createQueryClient()} />);
    expect(
      await screen.findByText(/Não foi possível carregar o seu perfil/, {}, { timeout: 4000 }),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
  });
});

/** Grava o corpo de cada `PATCH {ws}`. */
function spyPatchWorkspace() {
  const bodies: unknown[] = [];
  server.events.on('request:start', ({ request }) => {
    if (
      request.method === 'PATCH' &&
      new URL(request.url).pathname === `/v1/workspaces/${SEED_WS}`
    ) {
      void request
        .clone()
        .json()
        .then((body: unknown) => bodies.push(body));
    }
  });
  return bodies;
}

/** Troca o papel no workspace padrão. O `/v1/me` do mock só aponta workspace em que é `owner`. */
function setRole(role: 'owner' | 'editor' | 'viewer') {
  db.members.find((m) => m.workspace_id === SEED_WS && m.user_id === SEED.user)!.role = role;
  server.use(
    http.get(apiUrl('/v1/me'), () =>
      HttpResponse.json({
        ...mockMe,
        workspaces: workspacesOf(SEED.user),
        default_workspace_id: SEED_WS,
      }),
    ),
  );
}

describe('Espaço (FE-025)', () => {
  it('owner salva o nome: PATCH só com name, invalida workspace e me', async () => {
    const bodies = spyPatchWorkspace();
    const { user, queryClient } = await renderSettings();
    const form = await screen.findByRole('form', { name: 'Espaço' });
    const name = within(form).getByLabelText(/^Nome do espaço/);
    await waitFor(() => expect(name).toHaveValue('Minhas finanças'));
    expect(within(form).getByLabelText(/^Moeda/)).toBeDisabled();
    expect(within(form).getByLabelText(/^Moeda/)).toHaveValue('Real brasileiro (BRL)');
    expect(within(form).getByText('Outras moedas em breve.')).toBeVisible();
    expect(within(screen.getByRole('region', { name: 'Espaço' })).getByText('Dono')).toBeVisible();
    expect(await axe(form)).toHaveNoViolations();

    await user.clear(name);
    await user.type(name, 'Finanças da casa');
    const meBefore = queryClient.getQueryState(keys.me)?.dataUpdatedAt ?? 0;
    await user.click(within(form).getByRole('button', { name: 'Salvar nome' }));

    expect(await screen.findByText('Nome do espaço salvo.')).toBeVisible();
    expect(bodies).toEqual([{ name: 'Finanças da casa' }]);
    expect(bodies[0]).not.toHaveProperty('currency');
    expect(db.workspaces.find((w) => w.id === SEED_WS)?.name).toBe('Finanças da casa');
    await waitFor(() =>
      expect(queryClient.getQueryData<{ name: string }>(keys.workspace(SEED_WS))?.name).toBe(
        'Finanças da casa',
      ),
    );
    await waitFor(() =>
      expect(queryClient.getQueryState(keys.me)?.dataUpdatedAt ?? 0).toBeGreaterThan(meBefore),
    );
    expect(
      within(screen.getByRole('form', { name: 'Espaço' })).getByLabelText(/^Nome do espaço/),
    ).toHaveValue('Finanças da casa');
  });

  it('nome vazio não envia', async () => {
    const bodies = spyPatchWorkspace();
    const { user } = await renderSettings();
    const form = await screen.findByRole('form', { name: 'Espaço' });
    const name = within(form).getByLabelText(/^Nome do espaço/);
    await waitFor(() => expect(name).toHaveValue('Minhas finanças'));
    await user.clear(name);
    await user.click(within(form).getByRole('button', { name: 'Salvar nome' }));
    expect(await within(form).findByText('Use de 1 a 80 caracteres.')).toBeVisible();
    expect(bodies).toEqual([]);
  });

  it.each(['editor', 'viewer'] as const)('%s vê o nome com o campo desabilitado', async (role) => {
    setRole(role);
    await renderSettings();
    const form = await screen.findByRole('form', { name: 'Espaço' });
    const name = within(form).getByLabelText(/^Nome do espaço/);
    await waitFor(() => expect(name).toHaveValue('Minhas finanças'));
    expect(name).toBeDisabled();
    expect(name).toHaveAccessibleDescription('Só o dono do espaço pode mudar o nome.');
    expect(within(form).queryByRole('button', { name: 'Salvar nome' })).not.toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Espaço' })).getByText(
        role === 'editor' ? 'Ver e lançar' : 'Só ver',
      ),
    ).toBeVisible();
    expect(await axe(form)).toHaveNoViolations();
  });

  it('403 vira mensagem amigável', async () => {
    server.use(
      http.patch(apiUrl(`/v1/workspaces/${SEED_WS}`), () =>
        HttpResponse.json({ error: { code: 'FORBIDDEN', message: 'x' } }, { status: 403 }),
      ),
    );
    const { user } = await renderSettings();
    const form = await screen.findByRole('form', { name: 'Espaço' });
    const name = within(form).getByLabelText(/^Nome do espaço/);
    await waitFor(() => expect(name).toHaveValue('Minhas finanças'));
    await user.type(name, '!');
    await user.click(within(form).getByRole('button', { name: 'Salvar nome' }));
    expect(await within(form).findByRole('alert')).toHaveTextContent(
      'Você não tem mais permissão para mudar o nome deste espaço. Só o dono pode fazer isso.',
    );
  });

  it('erro ao carregar o espaço mostra "tentar de novo"', async () => {
    let calls = 0;
    server.use(
      http.get(apiUrl(`/v1/workspaces/${SEED_WS}`), () => {
        calls += 1;
        return HttpResponse.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 500 });
      }),
    );
    await renderSettings();
    expect(
      await screen.findByText(/Não foi possível carregar o espaço/, {}, { timeout: 4000 }),
    ).toBeVisible();
    expect(calls).toBeGreaterThan(0);
  });
});

describe('Trocar senha (FE-013)', () => {
  it('com confirmação diferente não envia', async () => {
    const bodies = spyPatchMe();
    const { user } = await renderSettings();
    const form = screen.getByRole('form', { name: 'Senha' });

    await user.type(within(form).getByLabelText(/^Senha atual/), SEED_PASSWORD);
    await user.type(within(form).getByLabelText(/^Nova senha/), 'nova-senha-123');
    await user.type(within(form).getByLabelText(/^Confirmar nova senha/), 'outra-senha-123');
    await user.click(within(form).getByRole('button', { name: 'Trocar senha' }));

    expect(await within(form).findByText('As senhas não são iguais.')).toBeVisible();
    expect(bodies).toEqual([]);
  });

  it('401 INVALID_CREDENTIALS marca o campo "senha atual"', async () => {
    const { user } = await renderSettings();
    const form = screen.getByRole('form', { name: 'Senha' });

    await user.type(within(form).getByLabelText(/^Senha atual/), 'errada-errada');
    await user.type(within(form).getByLabelText(/^Nova senha/), 'nova-senha-123');
    await user.type(within(form).getByLabelText(/^Confirmar nova senha/), 'nova-senha-123');
    await user.click(within(form).getByRole('button', { name: 'Trocar senha' }));

    const current = within(form).getByLabelText(/^Senha atual/);
    await waitFor(() => expect(current).toHaveAttribute('aria-invalid', 'true'));
    expect(current).toHaveAccessibleDescription('Senha atual incorreta.');
    expect(current).toHaveFocus();
    // A sessão continua: o 401 desta rota não derruba ninguém.
    expect(store.getState().status).toBe('authenticated');
  });

  it('troca certa envia as duas senhas, limpa o formulário e avisa que as outras sessões caíram', async () => {
    const bodies = spyPatchMe();
    const { user } = await renderSettings();
    const form = screen.getByRole('form', { name: 'Senha' });

    await user.type(within(form).getByLabelText(/^Senha atual/), SEED_PASSWORD);
    await user.type(within(form).getByLabelText(/^Nova senha/), 'nova-senha-123');
    await user.type(within(form).getByLabelText(/^Confirmar nova senha/), 'nova-senha-123');
    await user.click(within(form).getByRole('button', { name: 'Trocar senha' }));

    expect(
      await screen.findByText('Senha alterada. As outras sessões foram encerradas.'),
    ).toBeVisible();
    expect(bodies).toEqual([{ current_password: SEED_PASSWORD, new_password: 'nova-senha-123' }]);
    expect(within(form).getByLabelText(/^Senha atual/)).toHaveValue('');
    expect(store.getState().status).toBe('authenticated');
  });
});

describe('Sair de todos os dispositivos (FE-013)', () => {
  it('confirma, envia all_sessions: true e leva a /entrar', async () => {
    let body: unknown = null;
    server.use(
      http.post(apiUrl('/v1/auth/logout'), async ({ request }) => {
        body = await request.json();
        db.auth.signedIn = false;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { user, hub, queryClient } = await renderSettings();

    await user.click(screen.getByRole('button', { name: 'Sair de todos os dispositivos' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sair de todos os dispositivos?' });
    await user.click(within(dialog).getByRole('button', { name: 'Sair de todos' }));

    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeVisible();
    await waitFor(() => expect(window.location.pathname).toBe('/entrar'));
    expect(window.location.search).toBe('');
    expect(body).toEqual({ user_id: SEED.user, all_sessions: true });
    expect(userQueries(queryClient)).toHaveLength(0);
    expect(hub.sent).toContainEqual({ type: 'logout', account: SEED.user });
  });

  it('cancelar não sai', async () => {
    const { user } = await renderSettings();
    await user.click(screen.getByRole('button', { name: 'Sair de todos os dispositivos' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(store.getState().status).toBe('authenticated');
  });
});

describe('timezoneOptions', () => {
  it('tem America/Sao_Paulo e inclui o fuso salvo que falta', () => {
    expect(timezoneOptions()).toContain('America/Sao_Paulo');
    expect(timezoneOptions('Mars/Olympus')[0]).toBe('Mars/Olympus');
  });
});
