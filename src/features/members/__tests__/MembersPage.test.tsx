import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import type { Role } from '@/features/auth/types';
import { db } from '@/test/db';
import { mockId } from '@/test/factories';
import { SEED, SEED_WS, SHARED_WS, seedMembers } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

const BIA = mockId('user', 2);

let store: SessionStore;
let sent: { method: string; path: string; body: unknown }[];

beforeEach(() => {
  seedMembers(db);
  sent = [];
  server.events.on('request:start', ({ request }) => {
    if (request.method === 'GET' || !request.url.includes('/workspaces/')) return;
    const entry = { method: request.method, path: new URL(request.url).pathname, body: null };
    sent.push(entry);
    void request
      .clone()
      .text()
      .then((text) => Object.assign(entry, { body: text ? (JSON.parse(text) as unknown) : null }));
  });
});
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
});

async function renderPage(ws = SEED_WS) {
  window.history.replaceState(
    null,
    '',
    ws === SEED_WS ? '/configuracoes/membros' : `/trocar-espaco/${ws}?next=/configuracoes/membros`,
  );
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} />);
  await screen.findByRole('list', { name: 'Com acesso' });
  return { user, ...utils };
}

const as = (role: Role) => {
  db.members.find((m) => m.workspace_id === SHARED_WS && m.user_id === SEED.user)!.role = role;
};
const row = (name: string) => screen.findByRole('listitem', { name });
const openInvite = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole('button', { name: 'Convidar alguém' }));
  return screen.findByRole('dialog', { name: 'Convidar para Minhas finanças' });
};
const pickPerson = async (user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement) => {
  await user.click(within(dialog).getByRole('combobox', { name: /Quem é no cadastro/ }));
  await user.click(await screen.findByRole('option', { name: 'Bruno' }));
};

describe('Membros (FE-141)', () => {
  it('mostra quem tem acesso, o que cada um vê e os convites, e passa no axe', async () => {
    const { container } = await renderPage();
    const bia = await row('Bia');
    expect(bia).toHaveTextContent('bia@exemplo.com');
    expect(bia).toHaveTextContent('É Parceira no cadastro');
    expect(within(bia).getByRole('combobox', { name: 'Acesso de Bia' })).toHaveValue(
      'Ver e lançar',
    );
    const maria = await row('Maria');
    expect(maria).toHaveTextContent('Vê só o que Mãe deve');
    expect(maria).toHaveTextContent('Só o que deve');
    expect(await row('duda@exemplo.com')).toHaveTextContent(/Venceu em/);
    expect(await row('caio@exemplo.com')).toHaveTextContent(/Vale até/);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('o único dono não sai nem se rebaixa, e a tela diz por quê', async () => {
    const { user } = await renderPage();
    const me = await row('Ana');
    expect(within(me).getByRole('combobox', { name: 'Acesso de Ana' })).toBeDisabled();
    expect(within(me).queryByRole('button', { name: 'Sair do espaço' })).not.toBeInTheDocument();
    expect(me).toHaveTextContent(/Você é o único dono/);

    // Com outro dono, as duas coisas passam a valer.
    await user.click(within(await row('Bia')).getByRole('combobox', { name: 'Acesso de Bia' }));
    await user.click(await screen.findByRole('option', { name: 'Dono' }));
    const dialog = await screen.findByRole('dialog', { name: 'Dar a Bia o acesso de dono?' });
    await user.click(within(dialog).getByRole('button', { name: 'Dar acesso de dono' }));
    expect(await within(me).findByRole('button', { name: 'Sair do espaço' })).toBeVisible();
    expect(sent).toEqual([
      {
        method: 'PATCH',
        path: `/v1/workspaces/${SEED_WS}/members/${BIA}`,
        body: { role: 'owner' },
      },
    ]);
  });

  it('LAST_OWNER do servidor (outro dono saiu antes) vira aviso', async () => {
    db.members.find((m) => m.workspace_id === SEED_WS && m.user_id === BIA)!.role = 'owner';
    const { user } = await renderPage();
    const me = await row('Ana');
    db.members.find((m) => m.workspace_id === SEED_WS && m.user_id === BIA)!.role = 'editor';
    await user.click(within(me).getByRole('button', { name: 'Sair do espaço' }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Sair do espaço' }),
    );
    expect(await screen.findByText(/O espaço ficaria sem dono/)).toBeVisible();
    expect(await within(me).findByText(/Você é o único dono/)).toBeVisible();
  });

  it('mudar o próprio acesso atualiza a sessão na hora', async () => {
    db.members.find((m) => m.workspace_id === SEED_WS && m.user_id === BIA)!.role = 'owner';
    const { user } = await renderPage();
    await user.click(within(await row('Ana')).getByRole('combobox', { name: 'Acesso de Ana' }));
    await user.click(await screen.findByRole('option', { name: 'Só ver' }));
    const dialog = await screen.findByRole('dialog', { name: 'Deixar de ser dono?' });
    await user.click(within(dialog).getByRole('button', { name: 'Deixar de ser dono' }));
    await waitFor(() => expect(store.getState().role).toBe('viewer'));
    expect(screen.queryByRole('button', { name: 'Convidar alguém' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Novo lançamento' })).not.toBeInTheDocument();
  });

  it('remover diz o que acontece, para membro e para quem só vê o que deve', async () => {
    const { user } = await renderPage();
    await user.click(await screen.findByRole('button', { name: 'Remover Bia' }));
    let dialog = await screen.findByRole('dialog', { name: 'Remover Bia?' });
    expect(dialog).toHaveTextContent(/O que lançou continua aqui/);
    await user.click(within(dialog).getByRole('button', { name: 'Remover' }));
    await waitFor(() =>
      expect(screen.queryByRole('listitem', { name: 'Bia' })).not.toBeInTheDocument(),
    );

    await user.click(await screen.findByRole('button', { name: 'Remover Maria' }));
    dialog = await screen.findByRole('dialog', { name: 'Remover Maria?' });
    expect(dialog).toHaveTextContent(/deixa de ver o que deve/);
    await user.click(within(dialog).getByRole('button', { name: 'Remover' }));
    await waitFor(() =>
      expect(screen.queryByRole('listitem', { name: 'Maria' })).not.toBeInTheDocument(),
    );
  });

  it.each(['viewer', 'editor'] as const)('%s só vê a lista, e pode sair', async (role) => {
    as(role);
    const { user } = await renderPage(SHARED_WS);
    const me = await row('Ana');
    expect(me).toHaveTextContent(role === 'viewer' ? 'Só ver' : 'Ver e lançar');
    // O e-mail dos outros é só do dono.
    expect(await row('Bia')).not.toHaveTextContent('@');
    expect(within(me).queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Remover|Convidar/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Convites sem resposta')).not.toBeInTheDocument();

    await user.click(within(me).getByRole('button', { name: 'Sair do espaço' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sair de Finanças da família?' });
    await user.click(within(dialog).getByRole('button', { name: 'Sair do espaço' }));
    expect(await screen.findByText('Você saiu de Finanças da família.')).toBeVisible();
    await waitFor(() => expect(store.getState().workspaceId).toBe(SEED_WS));
    expect(screen.queryByText(/Você não tem mais acesso/)).not.toBeInTheDocument();
  });

  it('na demonstração, a lista não tem ações', async () => {
    db.users[0]!.is_demo = true;
    await renderPage();
    expect(screen.queryByRole('button', { name: /Remover|Convidar|Sair do/ })).toBeNull();
    expect(screen.queryByRole('combobox', { name: /Acesso de/ })).toBeNull();
  });
});

describe('Convidar', () => {
  it.each([
    ['Ver e lançar', 'editor', /bruno@exemplo.com vai ver tudo em Minhas finanças e poder lançar/],
    ['Só ver', 'viewer', /bruno@exemplo.com vai ver tudo em Minhas finanças, sem poder mudar/],
  ])('%s: explica, resume e envia o corpo', async (label, access, summary) => {
    const { user } = await renderPage();
    const dialog = await openInvite(user);
    await user.type(within(dialog).getByRole('textbox', { name: /E-mail/ }), 'bruno@exemplo.com');
    const option = within(dialog).getByRole('radio', { name: label });
    expect(option).toHaveAccessibleDescription(/Vê todos os gastos/);
    await user.click(option);
    expect(within(dialog).getByText(summary)).toBeVisible();
    expect(await axe(dialog)).toHaveNoViolations();
    await user.click(within(dialog).getByRole('button', { name: 'Enviar convite' }));
    expect(await row('bruno@exemplo.com')).toHaveTextContent(label);
    expect(sent.at(-1)).toEqual({
      method: 'POST',
      path: `/v1/workspaces/${SEED_WS}/invitations`,
      body: { email: 'bruno@exemplo.com', access, person_id: null },
    });
  });

  it('"Só o que deve" pede a pessoa, não oferece quem já tem conta e resume', async () => {
    const { user } = await renderPage();
    const dialog = await openInvite(user);
    await user.type(within(dialog).getByRole('textbox', { name: /E-mail/ }), 'bruno@exemplo.com');
    await user.click(within(dialog).getByRole('radio', { name: 'Só o que deve' }));
    await user.click(within(dialog).getByRole('button', { name: 'Enviar convite' }));
    expect(await within(dialog).findByText(/Escolha de quem são as contas/)).toBeVisible();
    expect(sent).toEqual([]);

    await user.click(within(dialog).getByRole('combobox', { name: /Quem é no cadastro/ }));
    // A Mãe e a Parceira já estão ligadas; "eu" não se convida.
    expect(await screen.findByRole('option', { name: 'Bruno' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Mãe|Parceira|Ana/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: 'Bruno' }));
    expect(
      within(dialog).getByText('bruno@exemplo.com vai ver só o que Bruno deve a você.'),
    ).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Enviar convite' }));
    expect(await screen.findByText(/Convite enviado para bruno@exemplo.com/)).toBeVisible();
    expect(sent.at(-1)!.body).toEqual({
      email: 'bruno@exemplo.com',
      access: 'person',
      person_id: SEED.people.friend,
    });
  });

  it('ALREADY_MEMBER aparece no e-mail, sem perder o que foi escolhido', async () => {
    const { user } = await renderPage();
    const dialog = await openInvite(user);
    const email = within(dialog).getByRole('textbox', { name: /E-mail/ });
    await user.type(email, 'bia@exemplo.com');
    await user.click(within(dialog).getByRole('radio', { name: 'Só ver' }));
    await pickPerson(user, dialog);
    await user.click(within(dialog).getByRole('button', { name: 'Enviar convite' }));
    expect(await within(dialog).findByText('Esta pessoa já tem esse acesso.')).toBeVisible();
    expect(email).toHaveFocus();
    expect(within(dialog).getByRole('radio', { name: 'Só ver' })).toBeChecked();
  });

  it('reenviar manda o mesmo convite; cancelar pede confirmação', async () => {
    const { user } = await renderPage();
    await user.click(
      await screen.findByRole('button', { name: 'Reenviar o convite de duda@exemplo.com' }),
    );
    expect(await screen.findByText(/Convite reenviado para duda@exemplo.com/)).toBeVisible();
    expect(sent.at(-1)!.body).toEqual({
      email: 'duda@exemplo.com',
      access: 'editor',
      person_id: null,
    });
    await waitFor(async () => expect(await row('duda@exemplo.com')).toHaveTextContent(/Vale até/));

    await user.click(
      screen.getByRole('button', { name: 'Cancelar o convite de caio@exemplo.com' }),
    );
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar convite' }));
    await waitFor(() =>
      expect(screen.queryByRole('listitem', { name: 'caio@exemplo.com' })).toBeNull(),
    );
    expect(sent.at(-1)).toMatchObject({
      method: 'DELETE',
      path: `/v1/workspaces/${SEED_WS}/invitations/${mockId('invitation', 1)}`,
    });
  });

  it('e-mail não confirmado: explica e oferece reenviar, no lugar do botão', async () => {
    db.users[0]!.email_verified_at = null;
    await renderPage();
    const status = screen
      .getAllByRole('status')
      .find((s) => /confirme antes o seu e-mail/.test(s.textContent))!;
    expect(status).toBeVisible();
    expect(within(status).getByRole('button', { name: /Reenviar/ })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Convidar alguém' })).not.toBeInTheDocument();
  });
});
