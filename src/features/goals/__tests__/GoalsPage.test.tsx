import { notifications } from '@mantine/notifications';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { db } from '@/test/db';
import { errorOnce } from '@/test/errors';
import { mockId } from '@/test/factories';
import { goalView } from '@/test/handlers/goals';
import { wsUrl } from '@/test/handlers';
import { asViewer } from '@/test/roles';
import { seedGoals } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';
import { goalForecast, sortGoals } from '../lib/forecast';

const [EMERGENCY, TRIP, LAPTOP, BIKE] = [1, 2, 3, 4].map((n) => mockId('goal', n)) as [
  string,
  string,
  string,
  string,
];

let store: SessionStore;
afterEach(() => {
  store?.stop();
  notifications.cleanQueue();
});

async function renderGoals() {
  window.history.replaceState(null, '', '/reservas');
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={createQueryClient()} />);
  await screen.findByRole('heading', { name: 'Reservas', level: 1 });
  return { user, ...utils };
}

const cards = async () =>
  within(await screen.findByRole('list', { name: 'Reservas' })).getAllByRole('listitem');
const row = (id: string) => db.goals.find((g) => g.id === id)!;
const text = (value: string) => value.replace(/\s/g, ' ');

describe('goalForecast e sortGoals', () => {
  it('monta a frase com os campos da API, com 1 mês no singular', () => {
    expect(
      text(
        goalForecast({
          monthly_contribution_cents: 0,
          remaining_cents: 900000,
          months_left: 18,
          expected_date: '2028-06-01',
        }),
      ),
    ).toBe('Faltam R$ 9.000,00 · 18 meses · jun/28');
    expect(
      text(
        goalForecast({
          monthly_contribution_cents: 0,
          remaining_cents: 1000,
          months_left: 1,
          expected_date: '2027-01-01',
        }),
      ),
    ).toBe('Faltam R$ 10,00 · 1 mês · jan/27');
    expect(
      text(
        goalForecast({
          monthly_contribution_cents: 0,
          remaining_cents: 1000,
          months_left: null,
          expected_date: null,
        }),
      ),
    ).toBe('Faltam R$ 10,00 · Sem aporte mensal definido');
    expect(
      goalForecast({
        monthly_contribution_cents: 0,
        remaining_cents: 0,
        months_left: 0,
        expected_date: null,
      }),
    ).toBe('Alvo atingido');
  });

  it('sem alvo: diz isso e o aporte por mês, e fica antes das atingidas (BE-215)', () => {
    seedGoals(db);
    const free = goalView({
      ...row(EMERGENCY),
      name: 'Livre',
      target_cents: null,
      monthly_contribution_cents: 30000,
    });
    expect(text(goalForecast(free))).toBe('Sem alvo · R$ 300,00 por mês');
    expect(goalForecast({ ...free, monthly_contribution_cents: 0 })).toBe('Sem alvo');
    expect(sortGoals([...db.goals.map(goalView), free]).map((g) => g.name)).toEqual([
      'Reserva de emergência',
      'Viagem',
      'Livre',
      'Notebook',
      'Bicicleta',
    ]);
  });

  it('alvo mais próximo primeiro, depois sem previsão, atingidas e arquivadas', () => {
    seedGoals(db);
    const near = { ...row(EMERGENCY), id: 'perto', name: 'Perto', target_cents: 60000 };
    const goals = [...db.goals, near].map(goalView);
    expect(sortGoals(goals).map((g) => g.name)).toEqual([
      'Perto',
      'Reserva de emergência',
      'Viagem',
      'Notebook',
      'Bicicleta',
    ]);
  });
});

describe('GoalsPage (FE-092)', () => {
  it('com aporte, sem aporte e com alvo atingido, com total e barra legível', async () => {
    seedGoals(db);
    const { container } = await renderGoals();
    const [emergency, trip, laptop, ...rest] = await cards();
    expect(rest).toHaveLength(0);

    expect(emergency).toHaveTextContent('Reserva de emergência');
    expect(emergency).toHaveTextContent('R$ 1.000,00 de R$ 10.000,00');
    expect(emergency).toHaveTextContent('Faltam R$ 9.000,00 · 18 meses · jun/28');
    const meter = within(emergency!).getByRole('meter', {
      name: 'Progresso de Reserva de emergência',
    });
    expect(text(meter.getAttribute('aria-valuetext')!)).toBe(
      'R$ 1.000,00 de R$ 10.000,00, Faltam R$ 9.000,00 · 18 meses · jun/28',
    );
    expect(within(emergency!).getByTestId('goal-fill')).toHaveStyle({ width: '10%' });
    expect(within(emergency!).queryByRole('button')).not.toBeInTheDocument();
    expect(within(emergency!).getByRole('link', { name: 'Reserva de emergência' })).toHaveAttribute(
      'href',
      `/reservas/${EMERGENCY}`,
    );

    expect(trip).toHaveTextContent('Sem aporte mensal definido');
    expect(within(trip!).getByRole('link', { name: 'Definir aporte de Viagem' })).toHaveAttribute(
      'href',
      `/reservas?dialog=editar-reserva&goal=${TRIP}`,
    );

    expect(laptop).toHaveTextContent('Alvo atingido');
    expect(within(laptop!).getByRole('button', { name: 'Arquivar Notebook' })).toBeVisible();

    // Só as ativas: 1.000 + 1.200 + 4.000.
    expect(screen.getByTestId('goals-total')).toHaveTextContent('R$ 6.200,00');
    expect((await axe(container)).violations).toEqual([]);
  });

  it('mostra o que a API manda, sem refazer a conta', async () => {
    seedGoals(db);
    server.use(
      http.get(wsUrl('/goals'), () =>
        HttpResponse.json({
          items: [{ ...goalView(row(EMERGENCY)), months_left: 7, expected_date: '2027-07-01' }],
        }),
      ),
    );
    await renderGoals();
    expect((await cards())[0]).toHaveTextContent('7 meses · jul/27');
  });

  it('arquiva a que chegou ao alvo, mostra as arquivadas e restaura', async () => {
    seedGoals(db);
    const { user } = await renderGoals();
    await user.click(await screen.findByRole('button', { name: 'Arquivar Notebook' }));
    const dialog = await screen.findByRole('dialog', { name: 'Arquivar Notebook?' });
    await user.click(within(dialog).getByRole('button', { name: 'Arquivar' }));
    await waitFor(async () => expect(await cards()).toHaveLength(2));
    expect(row(LAPTOP).archived_at).not.toBeNull();

    await user.click(screen.getByRole('switch', { name: 'Mostrar arquivadas' }));
    expect(
      (await cards()).map((c) => within(c).getByRole('link', { name: /^(?!Definir)/ }).textContent),
    ).toEqual(['Reserva de emergência', 'Viagem', 'Bicicleta', 'Notebook']);
    await user.click(screen.getByRole('button', { name: 'Restaurar Bicicleta' }));
    expect(await screen.findByText('Bicicleta voltou para a lista.')).toBeInTheDocument();
    expect(row(BIKE).archived_at).toBeNull();
  });

  it('vazia: explica para que serve e oferece criar', async () => {
    const { user } = await renderGoals();
    expect(await screen.findByRole('heading', { name: 'Nenhuma reserva ainda' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Criar reserva' }));
    expect(window.location.search).toBe('?dialog=nova-reserva');
  });

  it('carregando e erro, com tentar de novo', async () => {
    seedGoals(db);
    errorOnce('GET', '/goals', 400, 'VALIDATION_ERROR');
    const { user } = await renderGoals();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar as reservas.',
    );
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await cards()).toHaveLength(3);
  });

  it('viewer vê tudo, sem ações', async () => {
    seedGoals(db);
    asViewer();
    const { user } = await renderGoals();
    expect(await cards()).toHaveLength(3);
    await user.click(screen.getByRole('switch', { name: 'Mostrar arquivadas' }));
    expect(await cards()).toHaveLength(4);
    expect(screen.queryByRole('button', { name: /Criar|Arquivar|Restaurar/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Definir aporte/ })).toBeNull();
  });

  it('o menu leva a Reservas', async () => {
    await renderGoals();
    const nav = screen.getByRole('navigation', { name: 'Menu principal' });
    expect(within(nav).getByRole('link', { name: 'Reservas' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });
});

describe('Reserva sem alvo na lista (FE-176)', () => {
  it('mostra só o saldo, sem "de" nem barra, e soma no total', async () => {
    seedGoals(db);
    Object.assign(row(TRIP), { target_cents: null, monthly_contribution_cents: 30000 });
    const { container } = await renderGoals();
    const card = (await cards()).find((c) => c.textContent?.includes('Viagem'))!;
    expect(card).toHaveTextContent('R$ 1.200,00');
    expect(card).toHaveTextContent('Sem alvo · R$ 300,00 por mês');
    expect(card).not.toHaveTextContent('R$ 1.200,00 de');
    expect(within(card).queryByRole('meter')).not.toBeInTheDocument();
    expect(screen.getByTestId('goals-total')).toHaveTextContent('R$ 6.200,00');
    expect((await axe(container)).violations).toEqual([]);
  });
});
