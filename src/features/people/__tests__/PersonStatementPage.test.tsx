import type { QueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { keys } from '@/api/keys';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { formatMoney } from '@/lib/money';
import { db, workspacesOf } from '@/test/db';
import { errorOnce } from '@/test/errors';
import { makeSettlement, makeTransaction, mockId } from '@/test/factories';
import { apiUrl } from '@/test/handlers';
import { personCycleBalances } from '@/test/person-balances';
import { closeAndCarry } from '@/test/carryovers';
import { CARRIED_PERSON, mockMe, SEED, SEED_WS, seedCarriedDebt } from '@/test/seed';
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

const { partner, mother, self } = SEED.people;

function renderAt(path: string) {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const queryClient: QueryClient = createQueryClient();
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={queryClient} />);
  return { user, queryClient, ...utils };
}

async function openStatement(id: string = partner, name = 'Parceira', search = '') {
  const utils = renderAt(`/pessoas/${id}${search}`);
  await screen.findByRole('heading', { level: 1, name });
  return utils;
}

/** Caminho e query das chamadas de saldos e de acertos. */
function spyCalls() {
  const calls: string[] = [];
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    if (/\/(balances|settlements)/.test(url.pathname)) {
      calls.push(`${request.method} ${url.pathname.split(SEED_WS)[1]}${url.search}`);
    }
  });
  return calls;
}

/** Texto com os espaços normalizados (o `R$` vem com espaço fixo). */
const text = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ');
/** A frase do saldo total, no topo; o resumo de um ciclo aberto repete "te deve". */
const total = () => screen.getAllByText(/te deve/)[0]!;
const money = (cents: number) => formatMoney(cents).replace(/\s+/g, ' ');
const cycleButton = (label: string) => screen.findByRole('button', { name: new RegExp(label) });

/** As linhas do resumo do ciclo aberto na tela, cada uma com o rótulo e o valor. */
const summaryLines = () => {
  const values = screen.getAllByRole('definition');
  return screen.getAllByRole('term').map((label, i) => `${text(label)} ${text(values[i]!)}`);
};

/** Acerto de R$ 50,00 da Parceira no ciclo atual. */
function addOpenSettlement(amount = 5000) {
  const settlement = makeSettlement({ id: mockId('settlement', 2), amount_cents: amount });
  db.settlements.push({ ...settlement, workspace_id: SEED_WS });
}

describe('Extrato da pessoa (FE-070)', () => {
  it('saldo positivo mostra "te deve", e o total é a soma dos ciclos', async () => {
    const { container } = await openStatement();
    expect(text(total())).toBe(`Parceira te deve ${money(68210)}`);
    const sum = personCycleBalances(SEED_WS, { personId: partner }).reduce(
      (total, b) => total + b.balance_cents,
      0,
    );
    expect(sum).toBe(68210);

    const list = screen.getByRole('list', { name: 'Saldo por ciclo' });
    const cycles = within(list).getAllByRole('button');
    expect(cycles.map(text)).toEqual([
      expect.stringMatching(/^dez-26-jan-27 Atual/),
      expect.stringMatching(/^nov-dez-26 Fechado/),
    ]);
    expect(text(cycles[1]!)).toContain(`Te paga ${money(78610)}`);
    expect(text(cycles[1]!)).toContain(`Você paga ${money(0)}`);
    expect(text(cycles[1]!)).toContain(`Parceira já pagou ${money(-20000)}`);
    expect(text(cycles[1]!)).toContain(`Te deve ${money(58610)}`);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('saldo negativo mostra "Você deve", e zero diz que estão em dia', async () => {
    db.settlements.push({
      ...makeSettlement({ person_id: mother, amount_cents: 50000 }),
      workspace_id: SEED_WS,
    });
    const { unmount } = await openStatement(mother, 'Mãe');
    expect(text(screen.getByText(/^Você deve.*a Mãe/))).toBe(`Você deve ${money(5000)} a Mãe`);
    expect(text(await cycleButton('dez-26-jan-27'))).toContain('Você deve');
    unmount();
    store.stop();

    db.settlements.at(-1)!.amount_cents = 45000;
    await openStatement(mother, 'Mãe');
    expect(screen.getByText('Você e Mãe estão em dia.')).toBeVisible();
  });

  it('expandir ciclo chama balances?cycle_id= e lista partes e acertos que batem com a linha', async () => {
    const calls = spyCalls();
    const { user, container } = await openStatement();
    expect(calls).toEqual([`GET /people/${partner}/balances`]);

    const button = await cycleButton('nov-dez-26');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');

    const shares = await screen.findByRole('list', { name: 'Parceira te paga' });
    expect(calls).toContain(`GET /people/${partner}/balances?cycle_id=${SEED.cycles.closed}`);
    expect(within(shares).getByRole('link', { name: 'Pousada na serra' })).toBeVisible();
    expect(text(shares)).toContain('Parte de');
    // O total do lado dela é a coluna "Te paga", e o rodapé dos acertos é o que ela já pagou.
    expect(screen.getByText((_, el) => text(el) === `Total ${money(78610)}`)).toBeVisible();
    expect(screen.getByText('Nada para pagar neste ciclo.')).toBeVisible();
    const settlements = screen.getByRole('table', { name: 'Acertos em nov-dez-26' });
    expect(text(within(settlements).getAllByRole('row')[1]!)).toContain('01/12/2026');
    expect(await within(settlements).findByText('Conta corrente')).toBeVisible();
    expect(text(within(settlements).getAllByRole('row').at(-1)!)).toContain(money(20000));

    expect(screen.getByRole('link', { name: 'Ver lançamentos' })).toHaveAttribute(
      'href',
      `/ciclos/${SEED.cycles.closed}/lancamentos?person_id=${partner}`,
    );
    expect(await axe(container)).toHaveNoViolations();
  });

  it('parcela dividida mostra o número e o total (FE-133); compra à vista, não', async () => {
    db.transactions.push({
      ...makeTransaction({
        description: 'Geladeira',
        cycle_id: SEED.cycles.open,
        amount_cents: 30000,
        shares: [{ person_id: partner, person_name: 'Parceira', amount_cents: 15000 }],
        installment_plan_id: mockId('plan', 1),
        installment_number: 3,
        installments_count: 12,
      }),
      workspace_id: SEED_WS,
    });
    const { user, container } = await openStatement();
    await user.click(await cycleButton('dez-26-jan-27'));
    const shares = await screen.findByRole('list', { name: 'Parceira te paga' });
    const items = within(shares).getAllByRole('listitem');
    const parcel = items.find((li) => within(li).queryByRole('link', { name: 'Geladeira' }))!;
    expect(within(parcel).getByText('3 de 12')).toBeVisible();
    expect(text(parcel)).toContain('Geladeira parcela 3 de 12');
    for (const other of items.filter((li) => li !== parcel)) {
      expect(text(other)).not.toMatch(/parcela|\d de \d/);
    }
    expect(await axe(container)).toHaveNoViolations();
  });

  it('clicar numa parte abre o lançamento', async () => {
    const { user } = await openStatement();
    await user.click(await cycleButton('dez-26-jan-27'));
    await user.click(await screen.findByRole('link', { name: 'Jantar aniversário' }));
    expect(await screen.findByRole('dialog', { name: 'Editar lançamento' })).toBeVisible();
    expect(window.location.pathname).toBe(`/pessoas/${partner}`);
    expect(window.location.search).toContain(`id=${mockId('transaction', 1)}`);
  });

  it('excluir acerto pede confirmação, chama DELETE e devolve o valor ao saldo', async () => {
    addOpenSettlement();
    const calls = spyCalls();
    const { user, queryClient } = await openStatement();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    expect(text(total())).toContain(money(63210));
    await user.click(await cycleButton('dez-26-jan-27'));
    await user.click(
      await screen.findByRole('button', { name: /Excluir acerto de R\$\s50,00 em 14\/12\/2026/ }),
    );

    const dialog = await screen.findByRole('dialog', { name: 'Excluir acerto?' });
    expect(calls.some((c) => c.startsWith('DELETE'))).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));

    expect(await screen.findByText('Acerto excluído.')).toBeVisible();
    expect(calls).toContain(`DELETE /settlements/${mockId('settlement', 2)}`);
    await waitFor(() => expect(text(total())).toContain(money(68210)));
    // Sem acertos, o bloco some (FE-084).
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Acertos' })).not.toBeInTheDocument(),
    );
    expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.people(SEED_WS) });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.cycle(SEED_WS, SEED.cycles.open) });
  });

  it('erro ao excluir aparece no aviso e o acerto continua', async () => {
    addOpenSettlement();
    const { user } = await openStatement();
    await user.click(await cycleButton('dez-26-jan-27'));
    await user.click(await screen.findByRole('button', { name: /Excluir acerto/ }));
    errorOnce('DELETE', `/settlements/${mockId('settlement', 2)}`, 409, 'CYCLE_CLOSED');
    const dialog = await screen.findByRole('dialog', { name: 'Excluir acerto?' });
    await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    expect(await screen.findByText(/Este ciclo está fechado/)).toBeVisible();
    expect(screen.getByRole('button', { name: /Excluir acerto/ })).toBeInTheDocument();
  });

  it('ciclo fechado não mostra o botão excluir e diz por quê', async () => {
    const { user } = await openStatement();
    await user.click(await cycleButton('nov-dez-26'));
    await screen.findByRole('table', { name: 'Acertos em nov-dez-26' });
    expect(screen.queryByRole('button', { name: /Excluir acerto/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Reabra o ciclo para excluir um acerto/)).toBeVisible();
  });

  it('viewer não vê o botão excluir', async () => {
    addOpenSettlement();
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
    const { user } = await openStatement();
    await user.click(await cycleButton('dez-26-jan-27'));
    await screen.findByRole('table', { name: 'Acertos em dez-26-jan-27' });
    expect(screen.queryByRole('button', { name: /Excluir acerto/ })).not.toBeInTheDocument();
  });

  it('"Mostrar ciclos zerados" envia include_zero=true e fica na URL', async () => {
    db.settlements.push({
      ...makeSettlement({
        id: mockId('settlement', 3),
        cycle_id: SEED.cycles.closed,
        amount_cents: 58610,
      }),
      workspace_id: SEED_WS,
    });
    const calls = spyCalls();
    const { user } = await openStatement();
    expect(screen.queryByRole('button', { name: /nov-dez-26/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('switch', { name: 'Mostrar ciclos zerados' }));
    expect(text(await cycleButton('nov-dez-26'))).toContain('Em dia');
    expect(calls).toContain(`GET /people/${partner}/balances?include_zero=true`);
    expect(window.location.search).toBe('?zerados=1');
  });

  it('pessoa sem nada, pessoa que não existe e "eu"', async () => {
    db.people.push({
      id: mockId('person', 9),
      name: 'Tia Rosa',
      is_self: false,
      notes: null,
      archived_at: null,
      workspace_id: SEED_WS,
    });
    let view = await openStatement(mockId('person', 9), 'Tia Rosa', '?zerados=1');
    expect(screen.getByText('Você e Tia Rosa estão em dia.')).toBeVisible();
    expect(screen.getByText('Nada dividido ainda')).toBeVisible();
    view.unmount();
    store.stop();

    view = renderAt(`/pessoas/${mockId('person', 99)}`);
    expect(await screen.findByText('Pessoa não encontrada')).toBeVisible();
    view.unmount();
    store.stop();

    renderAt(`/pessoas/${self}`);
    expect(await screen.findByText('Você não tem extrato')).toBeVisible();
  });

  it('na lista de pessoas, o nome abre o extrato, menos o de "Você"', async () => {
    const { user } = renderAt('/pessoas');
    const link = await screen.findByRole('link', { name: 'Parceira' });
    expect(screen.queryByRole('link', { name: 'Ana' })).not.toBeInTheDocument();
    await user.click(link);
    expect(await screen.findByRole('heading', { level: 1, name: 'Parceira' })).toBeVisible();
    expect(window.location.pathname).toBe(`/pessoas/${partner}`);
  });
});

describe('Extrato: caminho do dinheiro entre ciclos (FE-084)', () => {
  it('ciclo zerado por transferência aparece com "Passou para", sem ligar os zerados', async () => {
    seedCarriedDebt(db);
    const { container } = await openStatement(CARRIED_PERSON, 'Laís');
    expect(text(total())).toBe(`Laís te deve ${money(140000)}`);
    const from = text(await cycleButton('^nov-dez-26'));
    expect(from).toContain(`Saldo ${money(0)}`);
    expect(from).toContain(`Passou para dez-26-jan-27 ${money(-90000)}`);
    expect(from).not.toContain('Em dia');
    const to = text(await cycleButton('^dez-26-jan-27'));
    expect(to).toContain(`Te deve ${money(140000)}`);
    expect(to).toContain(`Saldo de meses anteriores, de nov-dez-26 ${money(90000)}`);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('o link da transferência abre o outro ciclo e leva o foco, nos dois sentidos', async () => {
    seedCarriedDebt(db);
    const { user, container } = await openStatement(CARRIED_PERSON, 'Laís');
    await user.click(await cycleButton('^dez-26-jan-27'));
    const transfers = await screen.findByRole('list', { name: 'Transferências' });
    expect(text(transfers)).toBe(`Veio de nov-dez-26 ${money(90000)}`);
    await user.click(within(transfers).getByRole('link', { name: 'nov-dez-26' }));

    const from = await cycleButton('^nov-dez-26');
    expect(from).toHaveAttribute('aria-expanded', 'true');
    expect(from).toHaveFocus();
    expect(window.location.search).toBe(`?ciclo=${SEED.cycles.closed}`);
    await user.click(await screen.findByRole('link', { name: 'dez-26-jan-27' }));
    expect(await cycleButton('^dez-26-jan-27')).toHaveFocus();
    expect(await axe(container)).toHaveNoViolations();

    // Fechar o ciclo da URL tira o parâmetro, e o mesmo link volta a abri-lo.
    await user.click(await cycleButton('^dez-26-jan-27'));
    expect(window.location.search).toBe('');
    await user.click(screen.getByRole('link', { name: 'dez-26-jan-27' }));
    expect(await cycleButton('^dez-26-jan-27')).toHaveAttribute('aria-expanded', 'true');
  });

  it('o detalhe lista o que ela pagou, com a minha parte', async () => {
    db.transactions.push({
      ...makeTransaction({
        id: mockId('transaction', 80),
        cycle_id: SEED.cycles.open,
        description: 'Farmácia',
        amount_cents: 4000,
        my_amount_cents: 1500,
        account_id: null,
        paid_by_person_id: partner,
      }),
      workspace_id: SEED_WS,
    });
    const { user } = await openStatement();
    const button = await cycleButton('^dez-26-jan-27');
    expect(text(button)).toContain(`Você paga ${money(1500)}`);
    await user.click(button);
    const paid = await screen.findByRole('list', { name: 'Você paga a Parceira' });
    expect(within(paid).getByRole('link', { name: 'Farmácia' })).toBeVisible();
    expect(text(paid)).toContain(`Sua parte de ${money(4000)} que Parceira pagou`);
    expect(text(paid)).toContain(money(1500));
    expect(screen.queryByRole('heading', { name: 'Transferências' })).not.toBeInTheDocument();
  });

  it('o combinado é o valor do ciclo, e o resto conta no próximo (FE-163)', async () => {
    seedCarriedDebt(db);
    db.agreements.push({
      workspace_id: SEED_WS,
      cycle_id: SEED.cycles.open,
      person_id: CARRIED_PERSON,
      amount_cents: 100000,
    });
    const { user, unmount, container } = await openStatement(CARRIED_PERSON, 'Laís');
    const current = await cycleButton('^dez-26-jan-27');
    expect(text(current)).toContain(`Te deve ${money(100000)}`);
    expect(text(current)).toContain(`Combinado ${money(100000)} de ${money(140000)}`);
    expect(text(current)).toContain(`Fica para jan-fev-27 ${money(-40000)}`);
    const next = await cycleButton('^jan-fev-27');
    expect(text(next)).toContain(
      `Saldo de meses anteriores, de dez-26-jan-27 ${money(40000)}, ainda pode mudar`,
    );
    expect(text(next)).toContain(`Te deve ${money(40000)}`);
    const before = text(total());
    expect(before).toContain(money(140000));
    await user.click(next);
    expect(await screen.findByRole('button', { name: /PDF deste ciclo/ })).toBeVisible();
    expect(summaryLines()).toEqual([
      `Saldo de meses anteriores, de dez-26-jan-27, ainda pode mudar ${money(40000)}`,
      `Laís te deve ${money(40000)}`,
    ]);
    const transfers = screen.getByRole('list', { name: 'Transferências' });
    expect(text(transfers)).toBe(`Previsto de dez-26-jan-27 ${money(40000)}`);
    await user.click(within(transfers).getByRole('link'));
    expect(current).toHaveFocus();
    await user.click(next); // fecha: o resumo passa a ser só do atual
    await waitFor(() =>
      expect(summaryLines()).toEqual([
        `Laís te paga ${money(50000)}`,
        `Saldo de meses anteriores, de nov-dez-26 ${money(90000)}`,
        `Fica para jan-fev-27 ${money(-40000)}`,
        `Combinado ${money(100000)} de ${money(140000)}`,
        `Laís te deve ${money(100000)}`,
      ]),
    );
    expect(await axe(container)).toHaveNoViolations();
    unmount();
    store.stop();

    const open = db.cycles.find((c) => c.id === SEED.cycles.open)!;
    closeAndCarry(SEED_WS, open, '2027-01-10T12:00:00Z');
    await openStatement(CARRIED_PERSON, 'Laís');
    expect(text(total())).toBe(before);
    const received = text(await cycleButton('^jan-fev-27'));
    expect(received).toContain(`Saldo de meses anteriores, de dez-26-jan-27 ${money(140000)}`);
    expect(received).not.toContain('ainda pode mudar');
  });

  it('combinado pago em parte e inteiro (FE-163)', async () => {
    seedCarriedDebt(db);
    db.agreements.push({
      workspace_id: SEED_WS,
      cycle_id: SEED.cycles.open,
      person_id: CARRIED_PERSON,
      amount_cents: 100000,
    });
    const pay = (n: number, amount_cents: number) =>
      db.settlements.push({
        ...makeSettlement({
          id: mockId('settlement', n),
          person_id: CARRIED_PERSON,
          cycle_id: SEED.cycles.open,
          amount_cents,
        }),
        workspace_id: SEED_WS,
      });
    pay(50, 30000);
    const { queryClient } = await openStatement(CARRIED_PERSON, 'Laís');
    const current = await cycleButton('^dez-26-jan-27');
    expect(text(current)).toContain(`Te deve ${money(70000)}`);
    expect(text(current)).toContain(
      `Combinado ${money(100000)} de ${money(140000)}, faltam ${money(70000)}`,
    );
    pay(51, 70000);
    await queryClient.invalidateQueries();
    await waitFor(() => expect(text(current)).toContain(`Em dia ${money(0)}`));
    expect(text(current)).toContain(`Combinado ${money(100000)} de ${money(140000)}`);
    expect(text(current)).not.toContain('faltam');
    expect(text(await cycleButton('^jan-fev-27'))).toContain(`Te deve ${money(40000)}`);
    expect(text(total())).toContain(money(40000));
  });
});

describe('Extrato: receitas e despesas com a pessoa (FE-127)', () => {
  const entry = (n: number, type: 'income' | 'expense', description: string, cents: number) =>
    db.transactions.push({
      ...makeTransaction({
        id: mockId('transaction', n),
        cycle_id: SEED.cycles.open,
        type,
        description,
        amount_cents: cents,
        my_amount_cents: cents,
        account_id: null,
        due_date: '2026-12-20',
        settled_at: null,
        is_settled: false,
        counterparty_person_id: partner,
      }),
      workspace_id: SEED_WS,
    });

  it('os dois lados listam tudo, e o resumo no fim faz a conta', async () => {
    entry(90, 'income', 'Reembolso', 30000);
    entry(91, 'expense', 'Diarista', 12000);
    const { user, container } = await openStatement();
    const button = await cycleButton('^dez-26-jan-27');
    expect(text(button)).toContain(`Te paga ${money(39600)}`);
    expect(text(button)).toContain(`Você paga ${money(12000)}`);
    await user.click(button);

    const theyPay = await screen.findByRole('list', { name: 'Parceira te paga' });
    expect(within(theyPay).getByRole('link', { name: 'Jantar aniversário' })).toBeVisible();
    expect(text(theyPay)).toContain(`Reembolso 12/12 ${money(30000)}`);
    const iPay = screen.getByRole('list', { name: 'Você paga a Parceira' });
    expect(text(iPay)).toBe(`Diarista 12/12 ${money(12000)}`);
    expect(screen.getByRole('heading', { name: 'Resumo com Parceira' })).toBeVisible();
    expect(summaryLines()).toEqual([
      `Parceira te paga ${money(39600)}`,
      `Você paga a Parceira ${money(-12000)}`,
      `Parceira te deve ${money(27600)}`,
    ]);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('prestações e recorrentes no topo e sem data; "Parte de" só quando não é tudo dela (FE-175)', async () => {
    const add = (n: number, extra: Partial<(typeof db.transactions)[number]>) => {
      entry(n, 'expense', `Item ${n}`, 10000);
      Object.assign(db.transactions.at(-1)!, {
        counterparty_person_id: null,
        shares: [{ person_id: partner, person_name: 'Parceira', amount_cents: 10000 }],
        ...extra,
      });
    };
    db.transactions.length = 0;
    add(90, { occurred_on: '2026-12-06' });
    add(91, {
      occurred_on: '2026-12-07',
      shares: [{ person_id: partner, person_name: 'Parceira', amount_cents: 4000 }],
    });
    add(92, { occurred_on: '2026-12-20', recurring_template_id: mockId('recurring', 1) });
    add(93, {
      occurred_on: '2026-12-18',
      installment_number: 3,
      installments_count: 12,
      shares: [{ person_id: partner, person_name: 'Parceira', amount_cents: 5000 }],
    });
    const { user } = await openStatement();
    await user.click(await cycleButton('^dez-26-jan-27'));
    const list = await screen.findByRole('list', { name: 'Parceira te paga' });
    expect(within(list).getAllByRole('listitem').map(text)).toEqual([
      `Item 93 parcela 3 de 12 Parte de ${money(10000)} ${money(5000)}`,
      `Item 92 ${money(10000)}`,
      `Item 90 06/12 ${money(10000)}`,
      `Item 91 Parte de ${money(10000)}, 07/12 ${money(4000)}`,
    ]);
  });

  it('acertar o saldo quita a receita, que aparece como recebida', async () => {
    entry(90, 'income', 'Reembolso', 30000);
    addOpenSettlement(39600);
    const { user } = await openStatement();
    await user.click(await cycleButton('^dez-26-jan-27'));
    const theyPay = await screen.findByRole('list', { name: 'Parceira te paga' });
    expect(text(theyPay)).toContain(`Reembolso Recebido ${money(30000)}`);
    expect(summaryLines()).toEqual([
      `Parceira te paga ${money(39600)}`,
      `Parceira já pagou ${money(-39600)}`,
      `Tudo certo entre vocês ${money(0)}`,
    ]);
  });
});
