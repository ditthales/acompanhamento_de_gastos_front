import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { QueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createQueryClient } from '@/api/query-client';
import { keys } from '@/api/keys';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { apiUrl } from '@/test/handlers';
import { db, workspacesOf } from '@/test/db';
import { mockMe, SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

let store: SessionStore;
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
  vi.restoreAllMocks();
  notifications.clean();
  notifications.cleanQueue();
});

async function renderPeople() {
  window.history.replaceState(null, '', '/pessoas');
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const queryClient: QueryClient = createQueryClient();
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={queryClient} />);
  await screen.findByRole('heading', { name: 'Pessoas', level: 1 });
  await screen.findByRole('list', { name: 'Pessoas' });
  return { user, queryClient, ...utils };
}

/** Grava método, caminho, query e corpo das escritas em pessoas. */
function spyWrites() {
  const calls: { method: string; path: string; search: string; body: unknown }[] = [];
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    if (request.method === 'GET' || !url.pathname.includes('/people')) return;
    const entry = {
      method: request.method,
      path: url.pathname,
      search: url.search,
      body: undefined as unknown,
    };
    calls.push(entry);
    void request
      .clone()
      .text()
      .then((text) => (entry.body = text ? (JSON.parse(text) as unknown) : undefined));
  });
  return calls;
}

const rows = () => within(screen.getByRole('list', { name: 'Pessoas' })).getAllByRole('listitem');
const row = (name: string) => rows().find((li) => within(li).queryByText(name) !== null)!;

describe('Pessoas (FE-022)', () => {
  it('"Você" vem primeiro, sem Arquivar; as outras mostram o saldo total', async () => {
    const { container } = await renderPeople();
    const [first, ...others] = rows();
    expect(within(first!).getByText('Ana')).toBeVisible();
    expect(within(first!).getByText('Você')).toBeVisible();
    expect(within(first!).getByRole('button', { name: 'Editar Ana' })).toBeVisible();
    expect(within(first!).queryByRole('button', { name: /^Arquivar/ })).not.toBeInTheDocument();
    expect(others.map((li) => within(li).getByText(/^(Bruno|Mãe|Parceira)$/).textContent)).toEqual([
      'Bruno',
      'Mãe',
      'Parceira',
    ]);
    const partner = row('Parceira');
    expect(within(partner).getByText('Te deve')).toBeVisible();
    expect(within(partner).getByText('R$ 682,10')).toBeVisible();
    expect(within(row('Mãe')).getByRole('button', { name: 'Arquivar Mãe' })).toBeVisible();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('saldo negativo diz "Você deve" e saldo zero diz "Em dia"', async () => {
    db.people.find((p) => p.id === SEED.people.mother)!.balance_cents = -5000;
    db.people.find((p) => p.id === SEED.people.partner)!.balance_cents = 0;
    await renderPeople();
    expect(within(row('Mãe')).getByText('Você deve')).toBeVisible();
    expect(within(row('Mãe')).getByText('R$ 50,00')).toBeVisible();
    expect(within(row('Parceira')).getByText('Em dia')).toBeVisible();
  });

  it('dry_run com saldo aberto mostra o valor na confirmação, e só então arquiva', async () => {
    const calls = spyWrites();
    const { user, queryClient } = await renderPeople();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await user.click(within(row('Mãe')).getByRole('button', { name: 'Arquivar Mãe' }));
    const dialog = await screen.findByRole('dialog', { name: 'Arquivar Mãe?' });
    expect(
      within(dialog).getByText(`Mãe ainda deve R$ 450,00. Arquivar mesmo assim?`),
    ).toBeVisible();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: 'DELETE', search: '?dry_run=true' });
    expect(db.people.find((p) => p.id === SEED.people.mother)!.archived_at).toBeNull();

    await user.click(within(dialog).getByRole('button', { name: 'Arquivar' }));
    expect(await screen.findByText('Mãe foi para os arquivados.')).toBeVisible();
    expect(calls).toHaveLength(2);
    expect(calls[1]).toMatchObject({ method: 'DELETE', search: '' });
    await waitFor(() => expect(screen.queryByText('Mãe')).not.toBeInTheDocument());
    expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.people(SEED_WS) });
  });

  it('dry_run com saldo negativo diz quanto você deve à pessoa', async () => {
    db.people.find((p) => p.id === SEED.people.mother)!.balance_cents = -5000;
    const { user } = await renderPeople();
    await user.click(within(row('Mãe')).getByRole('button', { name: 'Arquivar Mãe' }));
    const dialog = await screen.findByRole('dialog', { name: 'Arquivar Mãe?' });
    expect(
      within(dialog).getByText(`Você ainda deve R$ 50,00 a Mãe. Arquivar mesmo assim?`),
    ).toBeVisible();
  });

  it('sem saldo, a confirmação só explica que o histórico continua', async () => {
    db.people.find((p) => p.id === SEED.people.mother)!.balance_cents = 0;
    const { user } = await renderPeople();
    await user.click(within(row('Mãe')).getByRole('button', { name: 'Arquivar Mãe' }));
    const dialog = await screen.findByRole('dialog', { name: 'Arquivar Mãe?' });
    expect(within(dialog).getByText(/os lançamentos e acertos antigos continuam/)).toBeVisible();
    expect(within(dialog).queryByText(/ainda deve/)).not.toBeInTheDocument();
  });

  it('dry_run com split_rules não deixa arquivar e lista as regras', async () => {
    const calls = spyWrites();
    const { user } = await renderPeople();
    await user.click(within(row('Parceira')).getByRole('button', { name: 'Arquivar Parceira' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Não dá para arquivar Parceira ainda',
    });
    const link = await within(dialog).findByRole('link', { name: 'Casal proporcional à renda' });
    expect(link).toHaveAttribute('href', `/cadastros/divisao?editar=${SEED.splitRule}`);
    expect(within(dialog).queryByRole('button', { name: 'Arquivar' })).not.toBeInTheDocument();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: 'DELETE', search: '?dry_run=true' });
    await user.click(within(dialog).getByRole('button', { name: 'Fechar' }));
    expect(db.people.find((p) => p.id === SEED.people.partner)!.archived_at).toBeNull();
  });

  it('cadastra uma pessoa com POST, e DUPLICATE_NAME marca o campo Nome', async () => {
    const calls = spyWrites();
    const { user } = await renderPeople();
    await user.click(screen.getByRole('button', { name: 'Nova pessoa' }));
    let form = await screen.findByRole('form', { name: 'Nova pessoa' });
    await user.type(within(form).getByLabelText(/^Nome/), 'Pai');
    await user.type(within(form).getByLabelText(/^Notas/), 'Paga no Pix');
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Pai cadastrada.')).toBeVisible();
    await waitFor(() => expect(calls[0]?.body).toBeDefined());
    expect(calls[0]).toMatchObject({ method: 'POST', body: { name: 'Pai', notes: 'Paga no Pix' } });
    await waitFor(() => expect(within(row('Pai')).getByText('Em dia')).toBeVisible());

    await user.click(screen.getByRole('button', { name: 'Nova pessoa' }));
    form = await screen.findByRole('form', { name: 'Nova pessoa' });
    await user.type(within(form).getByLabelText(/^Nome/), 'parceira');
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    const name = within(form).getByLabelText(/^Nome/);
    await waitFor(() => expect(name).toHaveAttribute('aria-invalid', 'true'));
    expect(within(form).getByText('Já existe uma pessoa ativa com esse nome.')).toBeVisible();
  });

  it('editar manda PATCH só com o que mudou', async () => {
    const calls = spyWrites();
    const { user } = await renderPeople();
    await user.click(within(row('Mãe')).getByRole('button', { name: 'Editar Mãe' }));
    const form = await screen.findByRole('form', { name: 'Editar Mãe' });
    await user.type(within(form).getByLabelText(/^Notas/), 'reembolsa até dia 10');
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Mãe salva.')).toBeVisible();
    await waitFor(() => expect(calls[0]?.body).toBeDefined());
    expect(calls[0]).toMatchObject({
      method: 'PATCH',
      path: `/v1/workspaces/${SEED_WS}/people/${SEED.people.mother}`,
      body: { notes: 'reembolsa até dia 10' },
    });
  });

  it('restaurar com outra ativa de mesmo nome mostra a mensagem no item', async () => {
    db.people.push({
      id: '0f000000-0000-4000-8000-000000000099',
      name: 'Mãe',
      is_self: false,
      notes: null,
      archived_at: '2026-11-01T12:00:00Z',
      balance_cents: 0,
      workspace_id: SEED_WS,
    });
    const { user } = await renderPeople();
    await user.click(screen.getByRole('switch', { name: 'Mostrar arquivados' }));
    const restore = await screen.findByRole('button', { name: 'Restaurar Mãe' });
    await user.click(restore);
    const archived = rows().find((li) => within(li).queryByText('Arquivado') !== null)!;
    expect(
      await within(archived).findByText(
        'Já existe outra pessoa ativa chamada Mãe. Renomeie uma delas antes de restaurar.',
      ),
    ).toBeVisible();
  });

  it('viewer vê a lista e os saldos, sem botões de escrita', async () => {
    db.members.find((m) => m.workspace_id === SEED_WS && m.user_id === SEED.user)!.role = 'viewer';
    server.use(
      http.get(apiUrl('/v1/me'), () =>
        HttpResponse.json({
          ...mockMe,
          workspaces: workspacesOf(SEED.user),
          default_workspace_id: SEED_WS,
        }),
      ),
    );
    await renderPeople();
    expect(within(row('Parceira')).getByText('R$ 682,10')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Nova pessoa' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^(Editar|Arquivar)/ })).not.toBeInTheDocument();
  });
});
