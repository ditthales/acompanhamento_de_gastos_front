import { notifications } from '@mantine/notifications';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { formatMoney } from '@/lib/money';
import { db } from '@/test/db';
import { errorOnce } from '@/test/errors';
import { mockId } from '@/test/factories';
import { goalBalance, goalCycleTotals, putPlan } from '@/test/goal-plans';
import { cycleSummary } from '@/test/handlers/cycle-views';
import { goalView } from '@/test/handlers/goals';
import { asViewer } from '@/test/roles';
import { SEED, SEED_WS, seedGoals } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';
import { movementEffect } from '../lib/forecast';

const [EMERGENCY, TRIP] = [mockId('goal', 1), mockId('goal', 2)];
const { open: OPEN, closed: CLOSED, planned: PLANNED } = SEED.cycles;
const goal = (id: string) => db.goals.find((g) => g.id === id)!;
const text = (value: string | null) => value?.replace(/\s/g, ' ') ?? null;

let store: SessionStore;
let writes: { method: string; path: string; body: Record<string, unknown> | null }[] = [];
const record = async ({ request }: { request: Request }) => {
  const { pathname } = new URL(request.url);
  if (request.method === 'GET' || !pathname.includes('/goal')) return;
  const body = await request.clone().text();
  writes.push({
    method: request.method,
    path: pathname.replace(/^.*\/workspaces\/[^/]+/, ''),
    body: body ? (JSON.parse(body) as Record<string, unknown>) : null,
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

/** Só a Emergência, com R$ 500,00 planejados e nada guardado no ciclo atual. */
function onlyPending() {
  db.goalMovements = db.goalMovements.filter((m) => m.cycle_id === CLOSED);
  db.goalPlans = [];
  putPlan(SEED_WS, EMERGENCY, OPEN, 50000);
}

const checklist = () => screen.findByRole('region', { name: 'Checklist' });
async function line(name: string) {
  const link = await within(await checklist()).findByRole('link', { name });
  return within(await checklist())
    .getAllByRole('listitem')
    .find((li) => li.contains(link))!;
}
async function openDialog(path: string, name: string) {
  const utils = renderAt(path);
  const dialog = await screen.findByRole('dialog', { name });
  await within(dialog).findByRole('form');
  return { ...utils, dialog, amount: within(dialog).getByRole('textbox', { name: 'Valor' }) };
}

describe('movementEffect', () => {
  const effect = (id: string, cents: number, changes = {}) =>
    movementEffect(goalView({ ...goal(id), ...changes }), cents, '2026-12-01');

  it('diz para quando o alvo vai, com a conta da API', () => {
    expect(effect(EMERGENCY, -70000)).toBe('O alvo passa de jun/28 para ago/28.');
    expect(effect(EMERGENCY, 100)).toBe('O alvo continua em jun/28.');
    expect(effect(EMERGENCY, 900000)).toBe('Com isso, você chega ao alvo.');
    // Notebook: atingido, com aporte de R$ 200,00.
    expect(effect(mockId('goal', 3), -40000)).toBe('O alvo passa a ser em fev/27.');
    expect(effect(mockId('goal', 3), 100)).toBe('O alvo continua atingido.');
    // Sem aporte mensal, não há previsão.
    expect(effect(TRIP, -100)).toBeNull();
  });
});

describe('Aportar e retirar (FE-094)', () => {
  it('retirada: mostra o efeito, manda o valor negativo e atualiza a página', async () => {
    const { user } = renderAt(`/reservas/${EMERGENCY}`);
    await user.click(await screen.findByRole('button', { name: 'Retirar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Retirar de Reserva de emergência' });
    await user.type(await within(dialog).findByRole('textbox', { name: 'Valor' }), '700');
    expect(within(dialog).getByText('O alvo passa de jun/28 para ago/28.')).toBeVisible();
    await user.type(within(dialog).getByLabelText('Notas'), 'Conserto');
    expect((await axe(within(dialog).getByRole('form'))).violations).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: 'Retirar' }));
    expect(
      await screen.findByText(
        'R$ 700,00 retirados de Reserva de emergência. Faltam R$ 9.700,00 · 20 meses · ago/28.',
      ),
    ).toBeVisible();
    expect(writes).toEqual([
      {
        method: 'POST',
        path: `/goals/${EMERGENCY}/movements`,
        body: {
          id: expect.any(String) as string,
          amount_cents: -70000,
          occurred_on: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) as string,
          notes: 'Conserto',
        },
      },
    ]);
    expect(screen.getByTestId('goal-balance')).toHaveTextContent('R$ 300,00');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('retirada maior que o saldo não é enviada', async () => {
    const { user, dialog, amount } = await openDialog(
      `/reservas/${EMERGENCY}?dialog=reserva&goal=${EMERGENCY}&tipo=retirada`,
      'Retirar de Reserva de emergência',
    );
    await user.type(amount, '1000,01{Enter}');
    expect(await within(dialog).findByText('Só há R$ 1.000,00 na reserva.')).toBeVisible();
    expect(writes).toEqual([]);
  });

  it('saldo que mudou no servidor: a recusa aparece no valor', async () => {
    const { user, dialog, amount } = await openDialog(
      `/reservas/${EMERGENCY}?dialog=reserva&goal=${EMERGENCY}&tipo=retirada`,
      'Retirar de Reserva de emergência',
    );
    goal(EMERGENCY).initial_balance_cents = 0;
    await user.type(amount, '900{Enter}');
    expect(await within(dialog).findByText('O valor passa do que há na reserva.')).toBeVisible();
  });

  it('aporte pelo checklist: vem com o que falta e conta naquele ciclo', async () => {
    const { user } = renderAt(`/ciclos/${OPEN}`);
    const trip = await line('Guardar em Viagem');
    await user.click(within(trip).getByRole('button', { name: 'Opções do aporte em Viagem' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Guardar outro valor' }));
    const dialog = await screen.findByRole('dialog', { name: 'Aportar em Viagem' });
    const amount = await within(dialog).findByRole('textbox', { name: 'Valor' });
    expect(amount).toHaveValue('300,00');
    expect(within(dialog).getByText('Conta no ciclo dez-26-jan-27.')).toBeVisible();
    await user.clear(amount);
    await user.type(amount, '100');
    await user.click(within(dialog).getByRole('button', { name: 'Aportar' }));
    await waitFor(async () =>
      expect(await line('Guardar em Viagem')).toHaveTextContent('Guardou R$ 300,00 de R$ 500,00'),
    );
    expect(writes[0]!.body).toMatchObject({ amount_cents: 10000, cycle_id: OPEN, notes: null });
  });

  it('sem ciclo para a data e ciclo fechado', async () => {
    const { user, dialog, amount } = await openDialog(
      `/reservas/${EMERGENCY}?dialog=reserva&goal=${EMERGENCY}&tipo=aporte`,
      'Aportar em Reserva de emergência',
    );
    await user.clear(amount);
    await user.type(amount, '10');
    const date = within(dialog).getByLabelText(/^Data/);
    await user.clear(date);
    await user.type(date, '2020-01-01');
    await user.click(within(dialog).getByRole('button', { name: 'Aportar' }));
    expect(await within(dialog).findByText(/Nenhum ciclo tem essa data/)).toBeVisible();

    errorOnce('POST', `/goals/${EMERGENCY}/movements`, 409, 'CYCLE_CLOSED');
    await user.click(within(dialog).getByRole('button', { name: 'Aportar' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/fechado/);
  });
});

describe('Reservas no checklist (FE-094)', () => {
  it('a caixa aporta o que falta, muda saldo, checklist e resumo, e desfaz', async () => {
    onlyPending();
    const { user } = renderAt(`/ciclos/${OPEN}`);
    const before = cycleSummary(SEED_WS, OPEN).pending_expense_cents;
    const box = within(await line('Guardar em Reserva de emergência')).getByRole('checkbox');
    await user.click(box);
    expect(await screen.findByText('R$ 500,00 guardados em Reserva de emergência.')).toBeVisible();
    expect(writes).toEqual([
      {
        method: 'POST',
        path: `/goals/${EMERGENCY}/movements`,
        body: { fulfill_plan: true, cycle_id: OPEN },
      },
    ]);
    expect(goalBalance(goal(EMERGENCY))).toBe(150000);
    const summary = screen.getByRole('region', { name: 'Resumo do mês' });
    const money = (cents: number) => text(formatMoney(cents))!;
    expect(await within(summary).findByText(money(before - 50000))).toBeVisible();
    const done = within(await line('Guardar em Reserva de emergência')).getByRole('checkbox');
    expect(done).toBeChecked();
    // Feito não desmarca pela caixa: o nome leva ao histórico.
    expect(done).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Desfazer' }));
    await waitFor(() => expect(goalBalance(goal(EMERGENCY))).toBe(100000));
    expect(await within(summary).findByText(money(before))).toBeVisible();
    await waitFor(async () =>
      expect(
        within(await line('Guardar em Reserva de emergência')).getByRole('checkbox'),
      ).not.toBeChecked(),
    );
  });

  it('se a API recusar, a caixa volta', async () => {
    onlyPending();
    errorOnce('POST', `/goals/${EMERGENCY}/movements`, 422, 'BUSINESS_RULE', [
      { issue: 'nothing_to_contribute' },
    ]);
    const { user } = renderAt(`/ciclos/${OPEN}`);
    await user.click(within(await line('Guardar em Reserva de emergência')).getByRole('checkbox'));
    expect(await screen.findByText('O aporte deste ciclo já foi feito.')).toBeVisible();
    await waitFor(async () =>
      expect(
        within(await line('Guardar em Reserva de emergência')).getByRole('checkbox'),
      ).not.toBeChecked(),
    );
  });

  it('parcial e retirada, com links para a reserva', async () => {
    const { container } = renderAt(`/ciclos/${OPEN}`);
    const trip = await line('Guardar em Viagem');
    expect(trip).toHaveTextContent('Guardou R$ 200,00 de R$ 500,00');
    expect(trip).toHaveTextContent('faltam R$ 300,00');
    expect(within(trip).getByRole('checkbox')).toBePartiallyChecked();

    const incomes = within(await checklist()).getByRole('list', { name: 'Receitas' });
    const withdrawal = within(incomes).getByRole('checkbox', {
      name: 'Retirada de Reserva de emergência, já recebida',
    });
    expect(withdrawal).toBeChecked();
    expect(withdrawal).toBeDisabled();
    expect(
      within(incomes).getByRole('link', { name: 'Retirada de Reserva de emergência' }),
    ).toHaveAttribute('href', `/reservas/${EMERGENCY}`);
    expect((await axe(container)).violations).toEqual([]);
  });

  it('"Não guardar neste ciclo" zera só este ciclo, e desfazer volta', async () => {
    onlyPending();
    putPlan(SEED_WS, EMERGENCY, PLANNED, 50000);
    const { user } = renderAt(`/ciclos/${OPEN}?pendentes=1`);
    const item = await line('Guardar em Reserva de emergência');
    await user.click(within(item).getByRole('button', { name: /^Opções do aporte/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Não guardar neste ciclo' }));
    expect(
      await screen.findByText('Reserva de emergência fica sem aporte neste ciclo.'),
    ).toBeVisible();
    await waitFor(() =>
      expect(
        screen.queryByRole('link', { name: 'Guardar em Reserva de emergência' }),
      ).not.toBeInTheDocument(),
    );
    expect(writes).toEqual([
      {
        method: 'PUT',
        path: `/cycles/${OPEN}/goals/${EMERGENCY}/plan`,
        body: { planned_cents: 0 },
      },
    ]);
    expect(goalCycleTotals(EMERGENCY, PLANNED).planned_cents).toBe(50000);

    await user.click(screen.getByRole('button', { name: 'Desfazer' }));
    expect(await line('Guardar em Reserva de emergência')).toBeVisible();
    expect(goalCycleTotals(EMERGENCY, OPEN).planned_cents).toBe(50000);
  });

  it('ciclo fechado e viewer: só leitura', async () => {
    putPlan(SEED_WS, EMERGENCY, CLOSED, 90000);
    const { unmount } = renderAt(`/ciclos/${CLOSED}`);
    const item = await line('Guardar em Reserva de emergência');
    expect(within(item).getByRole('checkbox')).toBeDisabled();
    expect(within(item).queryByRole('button')).not.toBeInTheDocument();
    unmount();
    store.stop();

    asViewer();
    renderAt(`/ciclos/${OPEN}?dialog=reserva&goal=${TRIP}&tipo=aporte`);
    const trip = await line('Guardar em Viagem');
    expect(within(trip).getByRole('checkbox')).toBeDisabled();
    expect(within(trip).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('Reservas no ciclo (FE-094)', () => {
  it('fechar o ciclo lista o aporte que falta e diz que ele não passa', async () => {
    const { user } = renderAt('/ciclos');
    await user.click(await screen.findByRole('button', { name: /dez-26-jan-27/ }));
    await user.click(await screen.findByRole('menuitem', { name: /^Fechar/ }));
    const dialog = await screen.findByRole('dialog', { name: /Fechar/ });
    expect(
      await within(dialog).findByText('Os R$ 300,00 de Viagem ainda não foram guardados'),
    ).toBeVisible();
    expect(
      within(dialog).getByText('O que não foi guardado não passa para o ciclo seguinte.'),
    ).toBeVisible();
  });

  it('o aviso do ciclo novo conta os aportes previstos', async () => {
    const { user } = renderAt('/ciclos?dialog=novo-ciclo');
    const dialog = await screen.findByRole('dialog', { name: 'Novo ciclo' });
    await user.click(await within(dialog).findByRole('button', { name: 'Criar ciclo' }));
    expect(await screen.findByText(/parcelas\. 1 aporte previsto\. 2 saldos/)).toBeVisible();
  });
});

describe('Ajustar saldo (FE-176)', () => {
  const openAdjust = async () => {
    const utils = renderAt(`/reservas/${EMERGENCY}`);
    await utils.user.click(await screen.findByRole('button', { name: 'Ajustar saldo' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Ajustar o saldo de Reserva de emergência',
    });
    const field = await within(dialog).findByRole('textbox', {
      name: 'Quanto há na reserva agora',
    });
    const save = () => utils.user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    return { ...utils, dialog, field, save };
  };

  it('mostra a diferença, grava o saldo e põe o ajuste no histórico, sem mexer no ciclo', async () => {
    const before = cycleSummary(SEED_WS, OPEN);
    const { user, dialog, field, save } = await openAdjust();
    await user.type(field, '1042,50');
    expect(within(dialog).getByRole('status')).toHaveTextContent(
      'R$ 42,50 a mais do que está aqui',
    );
    expect((await axe(within(dialog).getByRole('form'))).violations).toEqual([]);
    await save();
    expect(await screen.findByText('Saldo de Reserva de emergência: R$ 1.042,50.')).toBeVisible();
    expect(writes).toEqual([
      { method: 'PUT', path: `/goals/${EMERGENCY}/balance`, body: { balance_cents: 104250 } },
    ]);
    expect(screen.getByTestId('goal-balance')).toHaveTextContent('R$ 1.042,50');
    expect(cycleSummary(SEED_WS, OPEN)).toEqual(before);

    const remove = await screen.findByRole('button', { name: /^Excluir ajuste de/ });
    const [newest] = within(screen.getByRole('list', { name: 'Histórico' })).getAllByRole(
      'listitem',
    );
    expect(newest).toHaveTextContent('+R$ 42,50');
    await user.click(remove);
    const confirm = await screen.findByRole('dialog', { name: 'Excluir este ajuste?' });
    await user.click(within(confirm).getByRole('button', { name: 'Excluir' }));
    expect(await screen.findByText('Ajuste excluído.')).toBeVisible();
    expect(screen.getByTestId('goal-balance')).toHaveTextContent('R$ 1.000,00');
  });

  it('para menos e sem diferença; vazio não é enviado', async () => {
    const { user, dialog, field, save } = await openAdjust();
    await save();
    expect(await within(dialog).findByText('Informe quanto há na reserva.')).toBeVisible();
    expect(writes).toEqual([]);
    await user.type(field, '990');
    expect(within(dialog).getByRole('status')).toHaveTextContent('R$ 10,00 a menos');
    await user.clear(field);
    await user.type(field, '1000');
    expect(within(dialog).getByRole('status')).toHaveTextContent('O saldo já é esse');
  });

  it('retirar de uma reserva sem alvo não fala de alvo', async () => {
    goal(EMERGENCY).target_cents = null;
    const { user, dialog, amount } = await openDialog(
      `/reservas/${EMERGENCY}?dialog=reserva&goal=${EMERGENCY}&tipo=retirada`,
      'Retirar de Reserva de emergência',
    );
    await user.type(amount, '100');
    expect(within(dialog).getByRole('status')).toBeEmptyDOMElement();
    await user.click(within(dialog).getByRole('button', { name: 'Retirar' }));
    expect(await screen.findByText('R$ 100,00 retirados de Reserva de emergência.')).toBeVisible();
  });
});
