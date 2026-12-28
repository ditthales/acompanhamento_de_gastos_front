import { notifications } from '@mantine/notifications';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { db } from '@/test/db';
import { mockId } from '@/test/factories';
import { errorResponse, wsUrl } from '@/test/handlers';
import { asViewer } from '@/test/roles';
import { SEED, SEED_WS, seedMembers, seedPrepaid } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

const [MEAL, CULTURE] = [mockId('prepaidCard', 1), mockId('prepaidCard', 4)];
const BIA = SEED.people.partner;

let store: SessionStore;
beforeEach(() => {
  seedPrepaid(db);
  db.people.find((p) => p.id === BIA)!.name = 'Bia';
});
afterEach(() => {
  store.stop();
  notifications.cleanQueue();
});

async function renderCard(id = MEAL, name = 'Refeição') {
  window.history.replaceState(null, '', `/pre-pagos/${id}`);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const utils = render(<App sessionStore={store} />);
  await screen.findByRole('heading', { name, level: 1 });
  return { user: userEvent.setup(), ...utils };
}
const section = () => screen.findByRole('region', { name: 'Quem vê' });
const balance = () => screen.findByRole('switch', { name: 'Ver o saldo de Refeição: Bia' });
const movementsName = 'Mostrar os lançamentos de Refeição: Bia';
const shareOf = (personId: string) =>
  db.prepaidShares.find((s) => s.card_id === MEAL && s.person_id === personId);

describe('CardSharing (FE-167)', () => {
  it('ninguém ligado: só os membros veem, e o convite', async () => {
    await renderCard();
    const region = await section();
    expect(
      await within(region).findByText('Só quem é membro deste espaço vê este cartão.'),
    ).toBeVisible();
    expect(within(region).queryByRole('switch')).toBeNull();
    expect(within(region).getByRole('link', { name: 'convide-a primeiro' })).toHaveAttribute(
      'href',
      '/configuracoes/membros',
    );
  });

  it('liga o saldo, depois os lançamentos; desligar tira os dois, e dá para desfazer', async () => {
    seedMembers(db);
    const { user, container } = await renderCard();
    expect(await balance()).not.toBeChecked();
    expect(screen.queryByRole('switch', { name: movementsName })).toBeNull();

    await user.click(await balance());
    expect(await screen.findByText('Bia agora vê o saldo de Refeição.')).toBeVisible();
    expect(shareOf(BIA)).toMatchObject({ show_movements: false });
    expect(screen.queryByText('Só quem é membro deste espaço vê este cartão.')).toBeNull();

    const movements = screen.getByRole('switch', { name: movementsName });
    expect(movements).not.toBeChecked();
    expect(screen.getByText('Ela vê onde e quanto você gastou.')).toBeVisible();
    await user.click(movements);
    expect(await screen.findByText('Bia agora vê os lançamentos de Refeição.')).toBeVisible();
    expect(shareOf(BIA)).toMatchObject({ show_movements: true });
    expect((await axe(container)).violations).toEqual([]);

    await user.click(await balance());
    const message = await screen.findByText('Bia não vê mais Refeição.');
    expect(shareOf(BIA)).toBeUndefined();
    expect(screen.queryByRole('switch', { name: movementsName })).toBeNull();

    const toast = screen.getAllByRole('alert').find((alert) => alert.contains(message))!;
    await user.click(within(toast).getByRole('button', { name: 'Desfazer' }));
    await waitFor(() => expect(shareOf(BIA)).toMatchObject({ show_movements: true }));
    expect(await balance()).toBeChecked();
    // Só a Bia mudou.
    expect(shareOf(SEED.people.mother)).toBeUndefined();
  });

  it('a API recusa: a chave volta', async () => {
    seedMembers(db);
    server.use(
      http.put(wsUrl('/prepaid-cards/:id/shares/:personId'), () => errorResponse(500, 'INTERNAL')),
    );
    const { user } = await renderCard();
    await user.click(await balance());
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(await balance()).not.toBeChecked();
  });

  it('não carregou: o erro fica na seção', async () => {
    server.use(
      http.get(wsUrl('/prepaid-cards/:id/shares'), () => HttpResponse.json({}, { status: 400 })),
    );
    const { user } = await renderCard();
    const region = await section();
    expect(await within(region).findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar quem vê o cartão.',
    );
    server.resetHandlers();
    await user.click(within(region).getByRole('button', { name: 'Tentar de novo' }));
    expect(await within(region).findByText(/Só quem é membro/)).toBeVisible();
  });

  it.each(['editor', 'viewer'] as const)('%s não vê a seção', async (role) => {
    asViewer();
    db.members.find((m) => m.workspace_id === SEED_WS && m.user_id === SEED.user)!.role = role;
    await renderCard();
    expect(await screen.findByRole('region', { name: 'Lançamentos' })).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Quem vê' })).toBeNull();
  });

  it('cartão arquivado não tem a seção', async () => {
    await renderCard(CULTURE, 'Cultura');
    expect(await screen.findByRole('region', { name: 'Lançamentos' })).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Quem vê' })).toBeNull();
  });
});
