import { notifications } from '@mantine/notifications';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { db } from '@/test/db';
import { errorOnce } from '@/test/errors';
import { mockId } from '@/test/factories';
import { asViewer } from '@/test/roles';
import { SEED, SEED_WS, seedGoals } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';
import { suggestContribution } from '../lib/suggestion';

const EMERGENCY = mockId('goal', 1);
const row = (id: string) => db.goals.find((g) => g.id === id)!;

let store: SessionStore;
/** Escritas em reservas, na ordem, com o corpo. */
let writes: { method: string; path: string; body: unknown }[] = [];
const record = async ({ request }: { request: Request }) => {
  const { pathname } = new URL(request.url);
  if (request.method === 'GET' || !pathname.includes('/goal')) return;
  const text = await request.clone().text();
  writes.push({
    method: request.method,
    path: pathname.replace(/^.*\/workspaces\/[^/]+/, ''),
    body: text ? JSON.parse(text) : null,
  });
};
beforeEach(() => {
  writes = [];
  seedGoals(db);
  server.events.on('request:start', record);
});
afterEach(() => {
  server.events.removeListener('request:start', record);
  store?.stop();
  notifications.cleanQueue();
});

function renderAt(path: string) {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  return { user, ...render(<App sessionStore={store} queryClient={createQueryClient()} />) };
}

async function openForm(path: string, name: string) {
  const { user } = renderAt(path);
  const form = await screen.findByRole('form', { name });
  const field = (label: string) => within(form).getByLabelText(new RegExp(`^${label}`));
  const save = () => user.click(within(form).getByRole('button', { name: 'Salvar' }));
  return { user, form, field, save };
}

const history = async () =>
  within(await screen.findByRole('list', { name: 'Histórico' })).getAllByRole('listitem');

describe('suggestContribution', () => {
  it('divide o que falta pelos meses, para cima', () => {
    expect(suggestContribution('2026-12-01', '2027-12-15', 900000)).toEqual({
      kind: 'monthly',
      cents: 75000,
    });
    expect(suggestContribution('2026-12-01', '2027-03-01', 100000)).toEqual({
      kind: 'monthly',
      cents: 33334,
    });
  });

  it('no próprio mês pede tudo; data passada, vazia ou nada faltando', () => {
    expect(suggestContribution('2026-12-01', '2026-12-31', 5000)).toEqual({
      kind: 'monthly',
      cents: 5000,
    });
    expect(suggestContribution('2026-12-01', '2026-11-30', 5000)).toEqual({ kind: 'past' });
    expect(suggestContribution('2026-12-01', '', 5000)).toBeNull();
    expect(suggestContribution('2026-12-01', '2027-12-01', 0)).toBeNull();
  });
});

describe('GoalForm (FE-093)', () => {
  it('confere nome e alvo antes de enviar', async () => {
    const { user, form, field, save } = await openForm(
      '/reservas?dialog=nova-reserva',
      'Nova reserva',
    );
    await save();
    expect(await within(form).findByText('Informe um nome de até 80 caracteres.')).toBeVisible();
    await user.type(field('Nome'), 'Casa');
    await user.type(field('Alvo'), '0');
    await save();
    expect(within(form).getByText('Informe um alvo maior que zero.')).toBeVisible();
    expect(writes).toEqual([]);
  });

  it('cria só com o essencial e mostra na lista', async () => {
    const { user, form, field, save } = await openForm(
      '/reservas?dialog=nova-reserva',
      'Nova reserva',
    );
    expect(within(form).queryByRole('checkbox')).not.toBeInTheDocument();
    await user.type(field('Nome'), 'Casa');
    await user.type(field('Alvo'), '12000');
    await user.type(field('Aporte mensal'), '1000');
    await save();
    expect(await screen.findByText('Casa criada.')).toBeVisible();
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({
      method: 'POST',
      path: '/goals',
      body: {
        name: 'Casa',
        target_cents: 1200000,
        monthly_contribution_cents: 100000,
        initial_balance_cents: 0,
        target_date: null,
        color: null,
        notes: null,
      },
    });
    const list = screen.getByRole('list', { name: 'Reservas' });
    expect(await within(list).findByRole('link', { name: 'Casa' })).toBeVisible();
  });

  it('sugere o aporte pela data e usa o valor; data passada avisa', async () => {
    const { user, form, field } = await openForm('/reservas?dialog=nova-reserva', 'Nova reserva');
    await user.type(field('Alvo'), '10000');
    await user.click(within(form).getByRole('button', { name: 'Mais opções' }));
    // Até a seção abrir, os campos existem mas estão escondidos, e o texto digitado se perderia.
    await waitFor(() => expect(field('Quero chegar até')).toBeVisible());
    await user.type(field('Já tenho guardado'), '1000');
    await user.type(field('Quero chegar até'), '2027-12-10');
    expect(
      await within(form).findByText('Para chegar em dez/27, guarde R$ 750,00 por mês.'),
    ).toBeVisible();
    await user.click(within(form).getByRole('button', { name: 'Usar este valor' }));
    expect(field('Aporte mensal')).toHaveValue('750,00');
    expect(within(form).queryByRole('button', { name: 'Usar este valor' })).toBeNull();

    await user.clear(field('Quero chegar até'));
    await user.type(field('Quero chegar até'), '2026-10-10');
    expect(await within(form).findByText('Essa data já passou.')).toBeVisible();
  });

  it('editar o aporte muda os ciclos já criados por padrão, e a previsão vem da API', async () => {
    const { user, form, field, save } = await openForm(
      `/reservas/${EMERGENCY}?dialog=editar-reserva&goal=${EMERGENCY}`,
      'Editar Reserva de emergência',
    );
    expect(within(form).queryByRole('checkbox')).not.toBeInTheDocument();
    await user.clear(field('Aporte mensal'));
    await user.type(field('Aporte mensal'), '900');
    expect(
      within(form).getByRole('checkbox', { name: /Mudar também o ciclo atual/ }),
    ).toBeChecked();
    await save();
    expect(await screen.findByText('Faltam R$ 9.000,00 · 10 meses · out/27')).toBeVisible();
    expect(writes).toEqual([
      {
        method: 'PATCH',
        path: `/goals/${EMERGENCY}`,
        body: { monthly_contribution_cents: 90000, apply_to_open_cycles: true },
      },
    ]);
  });

  it('desligada, a opção manda apply_to_open_cycles falso', async () => {
    const { user, form, field, save } = await openForm(
      `/reservas?dialog=editar-reserva&goal=${EMERGENCY}`,
      'Editar Reserva de emergência',
    );
    await user.clear(field('Aporte mensal'));
    await user.click(within(form).getByRole('checkbox', { name: /Mudar também/ }));
    await save();
    await waitFor(() =>
      expect(writes).toEqual([
        expect.objectContaining({
          body: { monthly_contribution_cents: 0, apply_to_open_cycles: false },
        }),
      ]),
    );
  });

  it('nome repetido e saldo inicial baixo demais aparecem no campo', async () => {
    db.goalMovements = db.goalMovements.filter((m) => m.amount_cents < 0);
    row(EMERGENCY).initial_balance_cents = 100000;
    const { user, form, field, save } = await openForm(
      `/reservas?dialog=editar-reserva&goal=${EMERGENCY}`,
      'Editar Reserva de emergência',
    );
    await user.clear(field('Nome'));
    await user.type(field('Nome'), 'viagem');
    await save();
    expect(await within(form).findByText('Já existe um item com esse nome.')).toBeVisible();

    await user.type(field('Nome'), ' 2');
    await user.clear(field('Já tenho guardado'));
    await user.type(field('Já tenho guardado'), '100');
    await save();
    expect(
      await within(form).findByText('Com esse valor, a reserva ficaria com saldo negativo.'),
    ).toBeVisible();
  });
});

describe('GoalPage (FE-093)', () => {
  it('saldo, previsão, dados e histórico, sem violações de acessibilidade', async () => {
    Object.assign(row(EMERGENCY), { target_date: '2027-12-01', notes: 'Seis meses de contas.' });
    const { container } = renderAt(`/reservas/${EMERGENCY}`);
    expect(
      await screen.findByRole('heading', { name: 'Reserva de emergência', level: 1 }),
    ).toBeVisible();
    expect(screen.getByTestId('goal-balance')).toHaveTextContent('R$ 1.000,00 de R$ 10.000,00');
    expect(screen.getByText('Faltam R$ 9.000,00 · 18 meses · jun/28')).toBeVisible();
    expect(screen.getByText('dez/27: guarde R$ 750,00 por mês')).toBeVisible();
    expect(screen.getByText('Seis meses de contas.')).toBeVisible();

    const items = await history();
    await waitFor(() => expect(items[0]).toHaveTextContent('dez-26-jan-27'));
    expect(items[0]).toHaveTextContent('Retirada');
    expect(items[0]).toHaveTextContent('12/12/2026');
    expect(items[0]).toHaveTextContent('-R$ 700,00');
    expect(items[0]).toHaveTextContent('Conserto do carro');
    expect(items[1]).toHaveTextContent('+R$ 700,00');
    // O de novembro está num ciclo fechado.
    expect(within(items[2]!).queryByRole('button')).not.toBeInTheDocument();
    expect((await axe(container)).violations).toEqual([]);
  });

  it('excluir pede confirmação e devolve o saldo', async () => {
    const { user } = renderAt(`/reservas/${EMERGENCY}`);
    await user.click(await screen.findByRole('button', { name: 'Excluir retirada de 12/12/2026' }));
    const dialog = await screen.findByRole('dialog', { name: 'Excluir esta retirada?' });
    expect(writes).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    expect(await screen.findByText('Retirada excluída.')).toBeVisible();
    expect(screen.getByTestId('goal-balance')).toHaveTextContent('R$ 1.700,00 de R$ 10.000,00');
    expect(await history()).toHaveLength(2);
  });

  it('não exclui um aporte que deixaria o saldo negativo', async () => {
    row(EMERGENCY).initial_balance_cents = 0;
    db.goalMovements = db.goalMovements.filter((m) => m.cycle_id === SEED.cycles.open);
    const { user } = renderAt(`/reservas/${EMERGENCY}`);
    await user.click(await screen.findByRole('button', { name: 'Excluir aporte de 08/12/2026' }));
    const dialog = await screen.findByRole('dialog', { name: 'Excluir este aporte?' });
    await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    expect(await screen.findByText(/A reserva ficaria com saldo negativo/)).toBeVisible();
    expect(await history()).toHaveLength(2);
  });

  it('pagina o histórico', async () => {
    db.goalMovements = Array.from({ length: 25 }, (_, i) => ({
      workspace_id: SEED_WS,
      id: mockId('goalMovement', 100 + i),
      goal_id: EMERGENCY,
      kind: 'transfer' as const,
      cycle_id: SEED.cycles.open,
      amount_cents: 1000 + i,
      occurred_on: '2026-12-10',
      notes: null,
      created_at: `2026-12-10T12:00:${String(i).padStart(2, '0')}Z`,
    }));
    const { user } = renderAt(`/reservas/${EMERGENCY}`);
    expect(await history()).toHaveLength(20);
    await user.click(screen.getByRole('button', { name: 'Mostrar mais' }));
    await waitFor(async () => expect(await history()).toHaveLength(25));
    expect(screen.queryByRole('button', { name: 'Mostrar mais' })).not.toBeInTheDocument();
  });

  it('arquiva e restaura; o histórico continua', async () => {
    const { user } = renderAt(`/reservas/${EMERGENCY}`);
    await user.click(await screen.findByRole('button', { name: 'Arquivar Reserva de emergência' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Arquivar' }));
    expect(await screen.findByText('Arquivada')).toBeVisible();
    expect(await history()).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Restaurar Reserva de emergência' }));
    expect(await screen.findByText('Faltam R$ 9.000,00 · 18 meses · jun/28')).toBeVisible();
  });

  it('reserva inexistente: não encontrada, com link para a lista', async () => {
    renderAt(`/reservas/${mockId('goal', 99)}`);
    expect(await screen.findByRole('heading', { name: 'Reserva não encontrada' })).toBeVisible();
    const main = screen.getByRole('main');
    expect(within(main).getByRole('link', { name: 'Reservas' })).toHaveAttribute(
      'href',
      '/reservas',
    );
  });

  it('erro ao carregar oferece tentar de novo', async () => {
    errorOnce('GET', `/goals/${EMERGENCY}`, 400, 'VALIDATION_ERROR');
    const { user } = renderAt(`/reservas/${EMERGENCY}`);
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar');
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByTestId('goal-balance')).toBeVisible();
  });

  it('viewer vê tudo, sem ações', async () => {
    asViewer();
    renderAt(`/reservas/${EMERGENCY}?dialog=editar-reserva&goal=${EMERGENCY}`);
    expect(await history()).toHaveLength(3);
    const main = screen.getByRole('main');
    expect(within(main).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('Reserva sem alvo (FE-176)', () => {
  it('cria sem alvo; a data desejada só aparece com um', async () => {
    const { user, form, field, save } = await openForm(
      '/reservas?dialog=nova-reserva',
      'Nova reserva',
    );
    await user.type(field('Nome'), 'Investimentos');
    await user.click(within(form).getByRole('button', { name: 'Mais opções' }));
    expect(within(form).queryByLabelText('Quero chegar até')).not.toBeInTheDocument();
    await user.type(field('Alvo'), '10');
    expect(within(form).getByLabelText('Quero chegar até')).toBeInTheDocument();
    await user.clear(field('Alvo'));
    await save();
    expect(await screen.findByText('Investimentos criada.')).toBeVisible();
    expect(writes).toMatchObject([
      { method: 'POST', body: { name: 'Investimentos', target_cents: null, target_date: null } },
    ]);
  });

  it('tirar o alvo apaga a data e muda a página', async () => {
    row(EMERGENCY).target_date = '2027-12-01';
    const { user, field, save } = await openForm(
      `/reservas/${EMERGENCY}?dialog=editar-reserva&goal=${EMERGENCY}`,
      'Editar Reserva de emergência',
    );
    await user.clear(field('Alvo'));
    await save();
    await waitFor(() =>
      expect(writes).toEqual([
        expect.objectContaining({
          body: { target_cents: null, target_date: null, apply_to_open_cycles: true },
        }),
      ]),
    );
    await waitFor(() =>
      expect(screen.getByTestId('goal-balance')).toHaveTextContent(/R\$\s1\.000,00$/),
    );
    expect(screen.queryByRole('meter')).not.toBeInTheDocument();
    expect(screen.queryByText(/Faltam/)).not.toBeInTheDocument();
  });

  it('mudar só o nome de uma sem alvo não oferece mexer nos ciclos', async () => {
    row(EMERGENCY).target_cents = null;
    const { user, form, field, save } = await openForm(
      `/reservas?dialog=editar-reserva&goal=${EMERGENCY}`,
      'Editar Reserva de emergência',
    );
    await user.type(field('Nome'), ' 2');
    expect(within(form).queryByRole('checkbox', { name: /Mudar também/ })).not.toBeInTheDocument();
    await save();
    await waitFor(() =>
      expect(writes).toMatchObject([{ body: { name: 'Reserva de emergência 2' } }]),
    );
    expect(writes[0]!.body).toEqual({ name: 'Reserva de emergência 2' });
  });
});
