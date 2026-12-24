import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createQueryClient } from '@/api/query-client';
import { keys } from '@/api/keys';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { db, setCycles } from '@/test/db';
import { SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

let store: SessionStore;
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
  vi.restoreAllMocks();
});

function renderAt(url: string) {
  window.history.replaceState(null, '', url);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const queryClient: QueryClient = createQueryClient();
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={queryClient} />);
  return { user, queryClient, ...utils };
}

/** Abre `/ciclos` e clica em "Novo ciclo"; devolve o diálogo com o formulário pronto. */
async function openDialog() {
  const utils = renderAt('/ciclos');
  await screen.findByRole('table', { name: 'Ciclos' });
  await utils.user.click(screen.getByRole('button', { name: 'Novo ciclo' }));
  const dialog = await screen.findByRole('dialog', { name: 'Novo ciclo' });
  await within(dialog).findByRole('form', { name: 'Novo ciclo' });
  return { ...utils, dialog };
}

/** Grava os `POST` em `/cycles` com o corpo. */
function spyCreates() {
  const bodies: unknown[] = [];
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    if (request.method !== 'POST' || !url.pathname.endsWith('/cycles')) return;
    void request
      .clone()
      .json()
      .then((body: unknown) => bodies.push(body));
  });
  return bodies;
}

const field = (dialog: HTMLElement, label: RegExp) => within(dialog).getByLabelText(label);

describe('Novo ciclo (FE-031)', () => {
  it('padrões emendam no último ciclo; o rótulo segue a regra; envia os valores explícitos', async () => {
    const bodies = spyCreates();
    const { user, dialog, queryClient } = await openDialog();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    // Último ciclo do seed: jan-fev-27, de 05/01/2027 a 04/02/2027.
    expect(field(dialog, /Mês de referência/)).toHaveValue('2027-02');
    expect(field(dialog, /Início/)).toHaveValue('2027-02-05');
    expect(field(dialog, /Fim/)).toHaveValue('2027-03-04');
    expect(field(dialog, /Nome/)).toHaveValue('fev-mar-27');
    expect(
      within(dialog).getByText(
        'O ciclo já nasce com as faturas de 2 cartões, os recorrentes do mês e as parcelas que caem nele.',
      ),
    ).toBeVisible();
    expect(
      within(dialog).getByText('O ciclo vai do dia do salário até a véspera do próximo.'),
    ).toBeVisible();
    expect(field(dialog, /Tornar este o ciclo atual/)).not.toBeChecked();
    expect(await axe(within(dialog).getByRole('form'))).toHaveNoViolations();

    await user.click(within(dialog).getByRole('button', { name: 'Criar ciclo' }));
    const createdCycle = await waitFor(() => {
      const cycle = db.cycles.find((c) => c.label === 'fev-mar-27');
      expect(cycle).toBeDefined();
      return cycle!;
    });
    expect(bodies[0]).toEqual({
      reference_month: '2027-02-01',
      start_date: '2027-02-05',
      end_date: '2027-03-04',
      label: 'fev-mar-27',
      status: 'planned',
      close_current: false,
    });
    await waitFor(() => expect(window.location.pathname).toBe(`/ciclos/${createdCycle.id}`));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.cycles(SEED_WS) });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.workspace(SEED_WS), exact: true });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.people(SEED_WS) });
  });

  it('o toast mostra os números de generated', async () => {
    const { user, dialog } = await openDialog();
    await user.click(within(dialog).getByRole('button', { name: 'Criar ciclo' }));
    // Parceira e Mãe ficaram com saldo no ciclo fechado, que não tinha para onde passar (BE-113).
    expect(
      await screen.findByText(
        'Ciclo fev-mar-27 criado: 1 recorrentes e 1 parcelas. 2 saldos trazidos de ciclos anteriores.',
      ),
    ).toBeVisible();
  });

  it('sem saldos trazidos, o toast não fala deles', async () => {
    db.cycles = db.cycles.filter((c) => c.status !== 'closed');
    const { user, dialog } = await openDialog();
    await user.click(within(dialog).getByRole('button', { name: 'Criar ciclo' }));
    expect(
      await screen.findByText('Ciclo fev-mar-27 criado: 1 recorrentes e 1 parcelas.'),
    ).toBeVisible();
  });

  it('sem ciclo anterior: do dia 1 ao último dia do mês', async () => {
    setCycles([]);
    renderAt('/ciclos?dialog=novo-ciclo&mes=2027-02');
    const dialog = await screen.findByRole('dialog', { name: 'Novo ciclo' });
    await within(dialog).findByRole('form', { name: 'Novo ciclo' });
    expect(field(dialog, /Mês de referência/)).toHaveValue('2027-02');
    expect(field(dialog, /Início/)).toHaveValue('2027-02-01');
    expect(field(dialog, /Fim/)).toHaveValue('2027-02-28');
    expect(field(dialog, /Nome/)).toHaveValue('fev-27');
  });

  it('mudar o mês recalcula as datas; mudar as datas recalcula o rótulo, até o usuário editá-lo', async () => {
    const { user, dialog } = await openDialog();
    const end = field(dialog, /Fim/);
    await user.clear(end);
    await user.type(end, '2027-02-28');
    expect(field(dialog, /Nome/)).toHaveValue('fev-27');

    const name = field(dialog, /Nome/);
    await user.clear(name);
    await user.type(name, 'férias');
    await user.clear(end);
    await user.type(end, '2027-03-10');
    expect(name).toHaveValue('férias');
  });

  it('trocar o início leva o fim junto, até o usuário escolher o fim (FE-118)', async () => {
    const { user, dialog } = await openDialog();
    const start = field(dialog, /Início/);
    await user.clear(start);
    await user.type(start, '2027-02-10');
    expect(field(dialog, /Fim/)).toHaveValue('2027-03-09');
    await user.clear(field(dialog, /Fim/));
    await user.type(field(dialog, /Fim/), '2027-03-20');
    await user.clear(start);
    await user.type(start, '2027-02-12');
    expect(field(dialog, /Fim/)).toHaveValue('2027-03-20');
  });

  it('"Tornar atual" com ciclo aberto avisa e envia close_current: true', async () => {
    const bodies = spyCreates();
    const { user, dialog } = await openDialog();
    await user.click(field(dialog, /Tornar este o ciclo atual/));
    expect(await within(dialog).findByText('dez-26-jan-27 será fechado.')).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Criar ciclo' }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ status: 'open', close_current: true });
    await waitFor(() =>
      expect(db.cycles.find((c) => c.id === SEED.cycles.open)!.status).toBe('closed'),
    );
  });

  it('REFERENCE_MONTH_TAKEN aparece no campo mês', async () => {
    const { user, dialog } = await openDialog();
    const month = field(dialog, /Mês de referência/);
    await user.clear(month);
    await user.type(month, '2027-01');
    // Fora dos padrões: as datas não cruzam outro ciclo, só o mês repete.
    const start = field(dialog, /Início/);
    await user.clear(start);
    await user.type(start, '2027-06-01');
    const end = field(dialog, /Fim/);
    await user.clear(end);
    await user.type(end, '2027-06-30');
    await user.click(within(dialog).getByRole('button', { name: 'Criar ciclo' }));
    expect(await within(dialog).findByText('Já existe um ciclo para esse mês.')).toBeVisible();
    expect(month).toHaveAttribute('aria-invalid', 'true');
  });

  it('CYCLE_OVERLAP aparece nos campos de data', async () => {
    const { user, dialog } = await openDialog();
    const start = field(dialog, /Início/);
    await user.clear(start);
    await user.type(start, '2027-02-01');
    await user.click(within(dialog).getByRole('button', { name: 'Criar ciclo' }));
    expect(
      await within(dialog).findAllByText('Esse período se sobrepõe a outro ciclo.'),
    ).toHaveLength(2);
  });

  it('OPEN_CYCLE_EXISTS oferece fechar o atual e reenvia com close_current', async () => {
    // O app ainda não sabe do ciclo atual (workspace sem open_cycle_id), mas o servidor tem um.
    const bodies = spyCreates();
    const { user, dialog, queryClient } = await openDialog();
    queryClient.setQueryData(keys.workspace(SEED_WS), (old: object | undefined) => ({
      ...old,
      open_cycle_id: null,
    }));
    await user.click(field(dialog, /Tornar este o ciclo atual/));
    await user.click(within(dialog).getByRole('button', { name: 'Criar ciclo' }));
    expect(
      await within(dialog).findByText(
        'Já existe um ciclo atual. Feche-o para tornar este o atual.',
      ),
    ).toBeVisible();
    expect(bodies[0]).toMatchObject({ status: 'open', close_current: false });
    await user.click(within(dialog).getByRole('button', { name: 'Fechar o atual e abrir este' }));
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1]).toMatchObject({ status: 'open', close_current: true });
  });
});
