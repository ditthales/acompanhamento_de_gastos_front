import { notifications } from '@mantine/notifications';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { formatMoney } from '@/lib/money';
import { db, workspacesOf } from '@/test/db';
import { makeSettlement, makeTransaction, mockId } from '@/test/factories';
import { apiUrl, wsUrl } from '@/test/handlers';
import { closeAndCarry } from '@/test/carryovers';
import { mockMe, SEED, SEED_WS, seedCarriedDebt } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

let store: SessionStore;
afterEach(() => {
  store.stop();
  notifications.clean();
  notifications.cleanQueue();
});

const { partner, mother } = SEED.people;
const { open, closed } = SEED.cycles;
const money = (cents: number) => formatMoney(cents).replace(/\s+/g, ' ');

function renderDashboard(cycleId: string = open) {
  window.history.replaceState(null, '', `/ciclos/${cycleId}`);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  return {
    user,
    ...render(<App sessionStore={store} queryClient={createQueryClient()} />),
  };
}

const section = () => screen.findByRole('region', { name: 'Contas por pessoa' });

/** Cartão de uma pessoa, já carregado. */
async function card(name: string) {
  const heading = await within(await section()).findByRole('heading', { level: 3, name });
  return heading.closest('li')!;
}

/** As linhas da conta do cartão, com os espaços normalizados. */
const lines = (li: HTMLElement) =>
  within(within(li).getByRole('list', { name: /O que forma o saldo/ }))
    .getAllByRole('listitem')
    .map((item) => (item.textContent ?? '').replace(/\s+/g, ' ').trim());

/** Acerto extra, para mudar o saldo de alguém. */
function settle(person: string, cycle: string, amount: number) {
  db.settlements.push({
    ...makeSettlement({ person_id: person, cycle_id: cycle, amount_cents: amount }),
    workspace_id: SEED_WS,
  });
}

describe('Painel: Contas por pessoa (FE-043)', () => {
  it('mostra o saldo do ciclo separado do que ficou de ciclos anteriores', async () => {
    const { container } = renderDashboard();
    const li = await card('Parceira');
    expect(li).toHaveTextContent(`Deve neste ciclo ${money(9600)}`);
    expect(lines(li)).toEqual([`Parceira te paga ${money(9600)}`]);
    expect(li).toHaveTextContent(`De ciclos anteriores ${money(58610)}`);
    expect(within(li).getByRole('link', { name: 'Ver extrato de Parceira' })).toHaveAttribute(
      'href',
      `/pessoas/${partner}?ciclo=${open}`,
    );
    expect(await axe(container)).toHaveNoViolations();
  });

  it('pessoa com saldo anterior 0 não mostra a linha "de ciclos anteriores"', async () => {
    renderDashboard(closed);
    const li = await card('Parceira');
    expect(li).toHaveTextContent(`Deve neste ciclo ${money(58610)}`);
    expect(li).not.toHaveTextContent(/ciclos anteriores/);
  });

  it('saldo negativo mostra "Você deve", no ciclo e nos anteriores', async () => {
    settle(mother, open, 7350);
    settle(mother, closed, 43650);
    renderDashboard();
    const li = await card('Mãe');
    expect(li).toHaveTextContent(`Você deve ${money(5000)}`);
    expect(li).toHaveTextContent(`Você deve de ciclos anteriores ${money(1000)}`);
  });

  it('"Registrar acerto" abre o diálogo com pessoa e ciclo, e o cartão acompanha', async () => {
    const { user } = renderDashboard();
    await user.click(
      within(await card('Parceira')).getByRole('button', { name: 'Registrar acerto com Parceira' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Registrar acerto' });
    expect(window.location.search).toBe(`?dialog=acerto&person=${partner}&cycle=${open}`);
    expect(within(dialog).getByRole('combobox', { name: /Pessoa/ })).toHaveValue('Parceira');
    await user.click(await within(dialog).findByRole('button', { name: 'Recebi tudo' }));
    await waitFor(async () =>
      expect(await card('Parceira')).toHaveTextContent(`Em dia neste ciclo ${money(0)}`),
    );
  });

  it('quem eu devo tem "Pagar", que abre o acerto no sentido e com o valor certos (FE-080)', async () => {
    const { user } = renderDashboard();
    const li = await card('Bruno');
    expect(li).toHaveTextContent(`Você deve ${money(3000)}`);
    expect(within(li).queryByRole('button', { name: /Registrar acerto/ })).toBeNull();
    await user.click(within(li).getByRole('button', { name: 'Pagar a Bruno' }));
    const dialog = await screen.findByRole('dialog', { name: 'Registrar acerto' });
    expect(await within(dialog).findByRole('radio', { name: 'Paguei a Bruno' })).toBeChecked();
    expect(
      within(dialog).getByRole<HTMLInputElement>('textbox', { name: /^Valor/ }).value,
    ).toContain('30,00');
  });

  it('só aparece quem tem movimento ou saldo anterior; sem ninguém, a seção some', async () => {
    db.transactions = db.transactions.map((t) =>
      t.shares.some((s) => s.person_id === mother)
        ? { ...t, shares: t.shares.filter((s) => s.person_id !== mother) }
        : t,
    );
    const { unmount } = renderDashboard();
    await card('Parceira');
    expect(within(await section()).queryByText('Mãe')).not.toBeInTheDocument();
    unmount();
    store.stop();

    server.use(
      http.get(wsUrl('/cycles/:id/people-balances'), () => HttpResponse.json({ items: [] })),
    );
    renderDashboard();
    await screen.findByRole('region', { name: 'Checklist' });
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Contas por pessoa' })).toBeNull(),
    );
  });

  it('ciclo fechado desabilita "Registrar acerto"', async () => {
    renderDashboard(closed);
    expect(
      within(await card('Parceira')).getByRole('button', { name: /Registrar acerto/ }),
    ).toBeDisabled();
  });

  it('arquivada com saldo continua aparecendo, com a dica no lugar do botão', async () => {
    db.people.find((p) => p.id === mother)!.archived_at = '2026-12-01T00:00:00Z';
    renderDashboard();
    const li = await card('Mãe');
    expect(await within(li).findByText(/Pessoa arquivada\. Restaure/)).toBeVisible();
    expect(within(li).queryByRole('button', { name: /Registrar acerto/ })).toBeNull();
  });

  it('viewer vê os saldos, sem "Registrar acerto"', async () => {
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
    renderDashboard();
    const li = await card('Parceira');
    expect(within(li).queryByRole('button')).toBeNull();
    expect(within(li).getByRole('link', { name: /Ver extrato/ })).toBeVisible();
  });

  it('erro mostra a mensagem com "Tentar de novo"', async () => {
    server.use(
      http.get(
        wsUrl('/cycles/:id/people-balances'),
        () =>
          HttpResponse.json(
            { error: { code: 'FORBIDDEN', message: 'x', request_id: 'r1' } },
            { status: 403 },
          ),
        { once: true },
      ),
    );
    const { user } = renderDashboard();
    const region = await section();
    expect(await within(region).findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar os saldos por pessoa.',
    );
    await user.click(within(region).getByRole('button', { name: /tentar de novo/i }));
    expect(await card('Parceira')).toBeVisible();
  });
});

describe('Painel: de onde veio cada valor (FE-084)', () => {
  it('dívida que veio do ciclo fechado aparece separada das compras, e as linhas somam o destaque', async () => {
    seedCarriedDebt(db);
    const { container } = renderDashboard();
    const li = await card('Laís');
    expect(li).toHaveTextContent(`Deve neste ciclo ${money(140000)}`);
    await waitFor(() =>
      expect(lines(li)).toEqual([
        `Laís te paga ${money(50000)}`,
        `Veio de nov-dez-26 ${money(90000)}`,
      ]),
    );
    expect(li).not.toHaveTextContent(/ciclos anteriores/);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('o ciclo fechado diz para onde o saldo passou, sem chamar de "em dia"', async () => {
    seedCarriedDebt(db);
    renderDashboard(closed);
    const li = await card('Laís');
    expect(li).toHaveTextContent(`Saldo deste ciclo ${money(0)}`);
    await waitFor(() =>
      expect(lines(li)).toEqual([
        `Laís te paga ${money(230000)}`,
        `Laís já pagou ${money(-140000)}`,
        `Passou para dez-26-jan-27 ${money(-90000)}`,
      ]),
    );
  });

  it('o que ela pagou por mim e o que já acertou entram com sinal de menos', async () => {
    settle(partner, open, 2000);
    db.transactions.push({
      ...makeTransaction({
        id: mockId('transaction', 80),
        cycle_id: open,
        paid_by_person_id: partner,
        account_id: null,
        my_amount_cents: 1500,
      }),
      workspace_id: SEED_WS,
    });
    renderDashboard();
    const li = await card('Parceira');
    expect(li).toHaveTextContent(`Deve neste ciclo ${money(6100)}`);
    expect(lines(li)).toEqual([
      `Parceira te paga ${money(9600)}`,
      `Você paga a Parceira ${money(-1500)}`,
      `Parceira já pagou ${money(-2000)}`,
    ]);
  });

  it('previsto e transferido nunca aparecem juntos para o mesmo valor', async () => {
    seedCarriedDebt(db);
    const lais = mockId('person', 6);
    db.agreements.push({
      workspace_id: SEED_WS,
      cycle_id: open,
      person_id: lais,
      amount_cents: 100000,
    });
    const { unmount } = renderDashboard(SEED.cycles.planned);
    let li = await card('Laís');
    await waitFor(() =>
      expect(lines(li)).toEqual([`Previsto de dez-26-jan-27 ainda pode mudar ${money(40000)}`]),
    );
    expect(li).toHaveTextContent(`Deve neste ciclo ${money(40000)}`);
    // O previsto sai do saldo anterior: 1.400,00 ao todo, sem contar 400,00 duas vezes.
    expect(li).toHaveTextContent(`De ciclos anteriores ${money(100000)}`);
    // Só com o previsto, já dá para combinar: o resto segue para o ciclo seguinte (FE-145).
    expect(within(li).getByRole('button', { name: 'Combinar valor com Laís' })).toBeVisible();
    unmount();
    store.stop();

    settle(lais, open, 100000);
    closeAndCarry(
      SEED_WS,
      db.cycles.find((c) => c.id === open)!,
      '2027-01-10T12:00:00Z',
    );
    renderDashboard(SEED.cycles.planned);
    li = await card('Laís');
    await waitFor(() => expect(lines(li)).toEqual([`Veio de dez-26-jan-27 ${money(40000)}`]));
    expect(li).not.toHaveTextContent(/Previsto|ciclos anteriores/);
  });
});
