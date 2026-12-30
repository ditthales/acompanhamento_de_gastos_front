import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { cycleAmount } from '@/features/people/balance';
import { formatMoney as format } from '@/lib/money';
import { db, scoped } from '@/test/db';
import { makeCycle, makePerson, mockId } from '@/test/factories';
import { apiUrl } from '@/test/handlers';
import { personCycleBalances, personTotal } from '@/test/person-balances';
import {
  CARRIED_PERSON,
  SEED,
  SEED_WS,
  seedCarriedDebt,
  seedPrepaid,
  SHARED_WS,
} from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';
import type { DebtDetail } from '../types';

const CAIO = mockId('user', 40);
const CAIO_WS = mockId('workspace', 40);
const PERSON = SEED.people.partner;

const stores: SessionStore[] = [];
afterEach(() => stores.splice(0).forEach((store) => store.stop()));

/** Caio tem conta, um espaço próprio vazio e o cadastro ligado a uma pessoa do espaço da Ana. */
function guest(personId: string | null = PERSON) {
  db.users.push({ ...db.users[0]!, id: CAIO, email: 'caio@exemplo.com', display_name: 'Caio' });
  db.workspaces.push({
    id: CAIO_WS,
    name: 'Espaço do Caio',
    currency: 'BRL',
    created_at: '2026-12-01T12:00:00Z',
  });
  db.members.push({ workspace_id: CAIO_WS, user_id: CAIO, role: 'owner' });
  db.people.push(...scoped(CAIO_WS, [makePerson({ name: 'Caio', is_self: true })]));
  if (personId) db.personLinks.push({ person_id: personId, user_id: CAIO });
  db.auth = { signedIn: true, userId: CAIO };
}

function renderAt(path: string) {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  const store = createSessionStore({ createChannel: () => hub.channel() });
  stores.push(store);
  return { user: userEvent.setup(), store, ...render(<App sessionStore={store} />) };
}

/** O espaço depois de "R$" não quebra; o `toHaveTextContent` compara com um comum. */
const formatMoney = (cents: number) => format(cents).replace(/\s/g, ' ');
const path = () => window.location.pathname;
const total = () =>
  screen.findByText(/^(Você deve|Tudo em dia|.+ te deve)/, { selector: 'p, p > span:only-child' });

/** Uma resposta pronta, para os saldos que o cenário da Ana não tem. */
function answer(detail: Partial<DebtDetail>) {
  const body: DebtDetail = {
    person_id: PERSON,
    owner_name: 'Ana',
    workspace_name: 'Minhas finanças',
    total_balance_cents: 0,
    cycles: [],
    ...detail,
  };
  server.use(http.get(apiUrl('/v1/debts/:id'), () => HttpResponse.json(body)));
}

const cycle = (n: number, extra: Partial<DebtDetail['cycles'][number]> = {}) => ({
  cycle_id: mockId('cycle', 100 + n),
  label: `ciclo ${n}`,
  reference_month: `2026-${String(n).padStart(2, '0')}-01`,
  status: 'open' as const,
  owed_cents: 0,
  owed_to_me_cents: 0,
  paid_cents: 0,
  received_cents: 0,
  carried_in_cents: 0,
  carried_out_cents: 0,
  balance_cents: 0,
  agreed_cents: null,
  forecast_in_cents: 0,
  deferred_cents: 0,
  pending_cents: extra.balance_cents ?? 0,
  ...extra,
});
const item = (extra: Partial<NonNullable<DebtDetail['items']>[number]>) => ({
  kind: 'share' as const,
  occurred_on: '2026-12-10',
  description: 'Mercado',
  amount_cents: 1000,
  is_paid: false,
  installment_number: null,
  installments_count: null,
  is_recurring: false,
  ...extra,
});

/** A conta do ciclo aberto na tela, linha a linha. */
const reckoning = () => {
  const values = screen.getAllByRole('definition').map((el) => el.textContent);
  return screen
    .getAllByRole('term')
    .map((term, i) => `${term.textContent}: ${values[i]!.replace(/\s/g, ' ')}`);
};

describe('/o-que-devo (FE-143)', () => {
  it('mostra o mesmo saldo do extrato da dona, sem o total de nenhuma compra', async () => {
    guest();
    const cents = personTotal(SEED_WS, PERSON);
    expect(cents).toBeGreaterThan(0);
    const { container } = renderAt('/o-que-devo');

    expect(await screen.findByRole('heading', { name: 'Sua conta com Ana' })).toBeVisible();
    expect(await total()).toHaveTextContent(`Você deve ${formatMoney(cents)} a Ana`);
    expect(screen.getByText(/^Só Ana registra pagamentos/)).toBeVisible();

    const list = await screen.findByRole('list', { name: 'Você paga a Ana' });
    const shares = db.transactions.filter(
      (t) => t.cycle_id === SEED.cycles.open && t.shares.some((s) => s.person_id === PERSON),
    );
    expect(shares.length).toBeGreaterThan(0);
    for (const t of shares) {
      expect(within(list).getAllByText(new RegExp(t.description))[0]).toBeVisible();
      const mine = t.shares.find((s) => s.person_id === PERSON)!.amount_cents;
      if (mine !== t.amount_cents) {
        expect(container).not.toHaveTextContent(formatMoney(t.amount_cents));
      }
    }
    expect(await axe(container)).toHaveNoViolations();
  });

  it('em dia', async () => {
    guest();
    answer({ total_balance_cents: 0 });
    renderAt('/o-que-devo');
    expect(await total()).toHaveTextContent('Tudo em dia');
    expect(screen.getByRole('heading', { name: 'Nada dividido ainda' })).toBeVisible();
  });

  it('a dona é quem deve: "Ana te deve"', async () => {
    guest();
    answer({
      total_balance_cents: -3000,
      cycles: [cycle(12, { owed_to_me_cents: 3000, balance_cents: -3000 })],
      items: [item({ kind: 'paid_by_me', description: 'Jantar', amount_cents: -3000 })],
    });
    renderAt('/o-que-devo');
    expect(await total()).toHaveTextContent(`Ana te deve ${formatMoney(3000)}`);
    const list = await screen.findByRole('list', { name: 'Ana paga a você' });
    expect(within(list).getByRole('listitem')).toHaveTextContent(`Jantar`);
    expect(within(list).getByRole('listitem')).toHaveTextContent(formatMoney(3000));
  });

  it('prestações e recorrentes no topo e sem data (FE-175)', async () => {
    guest();
    answer({
      cycles: [cycle(12, { owed_cents: 4000 })],
      items: [
        item({ description: 'Mercado' }),
        item({ kind: 'charge', description: 'Aluguel', is_recurring: true }),
        item({ kind: 'charge', description: 'Internet', is_recurring: true, is_paid: true }),
        item({ description: 'Geladeira', installment_number: 3, installments_count: 12 }),
      ],
    });
    renderAt('/o-que-devo');
    const list = await screen.findByRole('list', { name: 'Você paga a Ana' });
    const rows = within(list)
      .getAllByRole('listitem')
      .map((li) => li.textContent.replace(/\s+/g, ' '));
    const amount = formatMoney(1000).replace(/\s/g, ' ');
    expect(rows).toEqual([
      `Aluguel ${amount}`,
      `Internet Já pago ${amount}`,
      `Geladeira 3 de 12 Sua parte ${amount}`,
      `Mercado Sua parte, 10/12 ${amount}`,
    ]);
  });

  it('ciclo com o que veio de antes, parcela, pagamento e o que passou para o próximo', async () => {
    guest();
    answer({
      total_balance_cents: 0,
      cycles: [
        cycle(12, {
          owed_cents: 10000,
          paid_cents: 4000,
          carried_in_cents: 2500,
          carried_out_cents: 8500,
        }),
      ],
      items: [
        item({ kind: 'carried_in', occurred_on: null, description: 'nov-26', amount_cents: 2500 }),
        item({
          description: 'Geladeira',
          amount_cents: 10000,
          installment_number: 3,
          installments_count: 12,
        }),
        item({ kind: 'payment', description: null, amount_cents: -4000, is_paid: true }),
        item({
          kind: 'carried_out',
          occurred_on: null,
          description: 'jan-27',
          amount_cents: -8500,
        }),
      ],
    });
    renderAt('/o-que-devo');
    const mine = await screen.findByRole('list', { name: 'Você paga a Ana' });
    expect(within(mine).getByText('3 de 12')).toBeVisible();
    const payments = screen.getByRole('list', { name: 'Pagamentos' });
    expect(within(payments).getByRole('listitem')).toHaveTextContent(
      `Você pagou a Ana 10/12 ${formatMoney(4000)}`,
    );
    expect(reckoning()).toEqual([
      `Saldo de meses anteriores, de nov-26: ${formatMoney(2500)}`,
      `Sua parte neste ciclo: ${formatMoney(10000)}`,
      `Você já pagou: ${formatMoney(-4000)}`,
      `Passou para jan-27: ${formatMoney(-8500)}`,
      `Tudo em dia: ${formatMoney(0)}`,
    ]);
  });

  describe('valor combinado (FE-164)', () => {
    const agree = (cycle_id: string, amount_cents: number) =>
      db.agreements.push({
        workspace_id: SEED_WS,
        cycle_id,
        person_id: CARRIED_PERSON,
        amount_cents,
      });
    const button = (label: string) =>
      screen.findByRole('button', { name: new RegExp(`^${label}`) });
    const text = (el: Element) => el.textContent.replace(/\s+/g, ' ');

    it('o ciclo mostra o combinado, e o resto aparece no próximo', async () => {
      seedCarriedDebt(db);
      agree(SEED.cycles.open, 100000);
      guest(CARRIED_PERSON);
      const { user, container } = renderAt('/o-que-devo');
      expect(await total()).toHaveTextContent(`Você deve ${formatMoney(140000)} a Ana`);

      const current = await button('dez-26-jan-27');
      expect(text(current)).toContain(`Você deve ${formatMoney(100000)}`);
      expect(text(current)).toContain(`Combinado ${formatMoney(100000)} de ${formatMoney(140000)}`);
      expect(text(current)).toContain(`Fica para jan-fev-27 ${formatMoney(-40000)}`);
      await waitFor(() =>
        expect(reckoning()).toEqual([
          `Saldo de meses anteriores, de nov-dez-26: ${formatMoney(90000)}`,
          `Sua parte neste ciclo: ${formatMoney(50000)}`,
          `Fica para jan-fev-27: ${formatMoney(-40000)}`,
          `Combinado: ${formatMoney(100000)} de ${formatMoney(140000)}`,
          `Você deve a Ana: ${formatMoney(100000)}`,
        ]),
      );

      const next = await button('jan-fev-27');
      expect(text(next)).toContain(`Você deve ${formatMoney(40000)}`);
      expect(text(next)).toContain(
        `Saldo de meses anteriores, de dez-26-jan-27 ${formatMoney(40000)}, ainda pode mudar`,
      );
      await user.click(current);
      await user.click(next);
      await waitFor(() =>
        expect(reckoning()).toEqual([
          `Saldo de meses anteriores, de dez-26-jan-27, ainda pode mudar: ${formatMoney(40000)}`,
          `Você deve a Ana: ${formatMoney(40000)}`,
        ]),
      );
      expect(screen.queryByRole('button', { name: /combin/i })).toBe(current);
      expect(await axe(container)).toHaveNoViolations();
    });

    it('cada ciclo vale o mesmo que no extrato da dona', async () => {
      seedCarriedDebt(db);
      agree(SEED.cycles.open, 100000);
      const owner = personCycleBalances(SEED_WS, { personId: CARRIED_PERSON });
      guest(CARRIED_PERSON);
      renderAt('/o-que-devo');
      for (const row of owner) {
        const { label, status } = db.cycles.find((c) => c.id === row.cycle_id)!;
        const cents = cycleAmount({ ...row, status });
        expect(text(await button(label))).toContain(formatMoney(cents));
      }
    });

    it('pago em parte e inteiro', async () => {
      const agreed = { owed_cents: 500000, agreed_cents: 150000, deferred_cents: 350000 };
      const half = cycle(12, {
        ...agreed,
        paid_cents: 50000,
        balance_cents: 450000,
        pending_cents: 100000,
      });
      const full = cycle(12, {
        ...agreed,
        paid_cents: 150000,
        balance_cents: 350000,
        pending_cents: 0,
      });
      guest();
      answer({ total_balance_cents: 450000, cycles: [half], items: [] });
      const { unmount } = renderAt('/o-que-devo');
      expect(text(await button('ciclo 12'))).toContain(
        `Você deve ${formatMoney(100000)} Combinado ${formatMoney(150000)} de ${formatMoney(500000)}, faltam ${formatMoney(100000)} Fica para o próximo ciclo ${formatMoney(-350000)}`,
      );
      unmount();
      answer({ total_balance_cents: 350000, cycles: [full], items: [] });
      renderAt('/o-que-devo');
      const paid = text(await button('ciclo 12'));
      expect(paid).toContain(
        `Em dia ${formatMoney(0)} Combinado ${formatMoney(150000)} de ${formatMoney(500000)} Fica`,
      );
      expect(paid).not.toContain('faltam');
    });

    it('ciclo fechado vale o saldo real', async () => {
      guest();
      const closed = cycle(11, {
        status: 'closed',
        owed_cents: 500000,
        paid_cents: 150000,
        balance_cents: 350000,
        agreed_cents: 150000,
        pending_cents: 0,
      });
      answer({ total_balance_cents: 350000, cycles: [closed], items: [] });
      renderAt('/o-que-devo');
      expect(text(await button('ciclo 11'))).toContain(`Você deve ${formatMoney(350000)}`);
    });

    it('com várias contas, a lista diz o combinado do ciclo atual', async () => {
      seedCarriedDebt(db);
      agree(SEED.cycles.open, 100000);
      guest(CARRIED_PERSON);
      const other = makePerson({ name: 'Caio' });
      db.people.push(...scoped(SHARED_WS, [other]));
      db.personLinks.push({ person_id: other.id, user_id: CAIO });
      renderAt('/o-que-devo');
      const link = await screen.findByRole('link', { name: /Minhas finanças/ });
      expect(text(link)).toContain(`Você deve ${formatMoney(140000)}`);
      expect(text(link)).toContain(`${formatMoney(100000)} em dez-26-jan-27`);
    });
  });

  it('várias contas: primeiro a lista, e cada uma abre a sua', async () => {
    guest();
    const other = makePerson({ name: 'Caio' });
    db.people.push(...scoped(SHARED_WS, [other]));
    db.personLinks.push({ person_id: other.id, user_id: CAIO });
    const { user } = renderAt('/o-que-devo');
    const list = await screen.findByRole('list', { name: 'O que devo' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    await user.click(within(list).getByRole('link', { name: /Minhas finanças/ }));
    await waitFor(() => expect(path()).toBe(`/o-que-devo/${PERSON}`));
    expect(await screen.findByRole('heading', { name: 'Sua conta com Ana' })).toBeVisible();
    await user.click(await screen.findByRole('link', { name: 'O que devo' }));
    expect(await screen.findByRole('list', { name: 'O que devo' })).toBeVisible();
  });

  it('perdeu o acesso: explica', async () => {
    guest(null);
    renderAt(`/o-que-devo/${PERSON}`);
    expect(
      await screen.findByRole('heading', { name: 'Nenhuma conta para mostrar' }),
    ).toBeVisible();
    expect(screen.getByText(/pode ter tirado o acesso/)).toBeVisible();
  });

  it('perdeu o acesso com a tela aberta: abrir outro ciclo explica', async () => {
    guest();
    const { user } = renderAt('/o-que-devo');
    await screen.findByRole('list', { name: 'Você paga a Ana' });
    db.personLinks = [];
    const cycles = within(screen.getByRole('list', { name: 'Sua conta por ciclo' }));
    await user.click(cycles.getAllByRole('button', { expanded: false })[0]!);
    expect(
      await screen.findByRole('heading', { name: 'Nenhuma conta para mostrar' }),
    ).toBeVisible();
  });
});

describe('cartões compartilhados com você (FE-167)', () => {
  const [MEAL, FUEL, CULTURE] = [1, 3, 4].map((n) => mockId('prepaidCard', n)) as [
    string,
    string,
    string,
  ];
  const share = (card_id: string, show_movements = false) =>
    db.prepaidShares.push({ card_id, person_id: PERSON, show_movements });
  const block = () => screen.findByRole('region', { name: 'Cartões compartilhados com você' });
  const text = (el: Element) => (el.textContent ?? '').replace(/\s/g, ' ');
  const cards = async () =>
    within(await block())
      .getAllByRole('listitem')
      .map(text);
  const cents = () => personTotal(SEED_WS, PERSON);

  it('só o que ela mostra, só leitura, sem mudar o total, no app reduzido', async () => {
    guest();
    seedPrepaid(db);
    share(MEAL);
    share(CULTURE); // arquivado: não aparece
    const { container } = renderAt('/o-que-devo');
    const region = await block();
    expect(await cards()).toEqual([
      expect.stringMatching(/^Refeição R\$ 420,00 R\$ .+ por dia até/),
    ]);
    expect(
      within(region).getByText('Só para acompanhar. Não faz parte do que você deve.'),
    ).toBeVisible();
    expect(within(region).queryByRole('button')).toBeNull();
    expect(container).not.toHaveTextContent('Alimentação');
    expect(await total()).toHaveTextContent(`Você deve ${formatMoney(cents())} a Ana`);
    // Depois do total, antes dos ciclos.
    const cycles = screen.getByRole('list', { name: /ciclo/i });
    expect(region.compareDocumentPosition(cycles) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('recarga atrasada, sem o valor dela, e saldo negativo', async () => {
    guest();
    seedPrepaid(db);
    share(FUEL);
    share(MEAL);
    db.prepaidMovements.find((m) => m.card_id === MEAL && m.kind === 'opening')!.amount_cents =
      -90000;
    renderAt('/o-que-devo');
    expect(await cards()).toEqual([
      expect.stringMatching(/^Combustível R\$ 35,50 Recarga prevista para \d\d\/\d\d$/),
      expect.stringMatching(/^Refeição -R\$ 600,00 Saldo negativo$/),
    ]);
  });

  it('com os lançamentos liberados, o cartão abre e fecha', async () => {
    guest();
    seedPrepaid(db);
    share(MEAL, true);
    const { user, container } = renderAt('/o-que-devo');
    const card = await screen.findByRole('button', { name: /Refeição/ });
    expect(card).toHaveAttribute('aria-expanded', 'false');
    await user.click(card);
    const region = await block();
    expect(await within(region).findByText('Almoço de aniversário')).toBeVisible();
    // Nenhum lançamento abre.
    expect(within(region).getAllByRole('button')).toEqual([card]);
    expect(await axe(container)).toHaveNoViolations();
    await user.click(card);
    expect(within(region).queryByText('Almoço de aniversário')).toBeNull();
  });

  it('ela deixou de mostrar os lançamentos: o cartão deixa de abrir', async () => {
    guest();
    seedPrepaid(db);
    share(MEAL, true);
    const { user } = renderAt('/o-que-devo');
    const card = await screen.findByRole('button', { name: /Refeição/ });
    db.prepaidShares[0]!.show_movements = false;
    await user.click(card);
    await waitFor(() => expect(screen.queryByRole('button', { name: /Refeição/ })).toBeNull());
    expect(await cards()).toHaveLength(1);
  });

  it('sem dever nada, vê o cartão', async () => {
    guest();
    seedPrepaid(db);
    share(MEAL);
    answer({ total_balance_cents: 0 });
    renderAt('/o-que-devo');
    expect(await total()).toHaveTextContent('Tudo em dia');
    expect(await cards()).toHaveLength(1);
  });

  it.each([
    ['nenhum cartão', 200],
    ['perdeu o acesso', 404],
  ])('%s: o bloco não existe', async (_, status) => {
    guest();
    let asked = 0;
    server.use(
      http.get(apiUrl('/v1/debts/:id/prepaid-cards'), () => {
        asked += 1;
        return HttpResponse.json(
          status === 200 ? { items: [] } : { error: { code: 'NOT_FOUND', message: 'x' } },
          { status },
        );
      }),
    );
    renderAt('/o-que-devo');
    await total();
    await waitFor(() => expect(asked).toBe(1));
    expect(screen.queryByText('Cartões compartilhados com você')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('não carregou: o erro fica no bloco, e a conta continua', async () => {
    guest();
    seedPrepaid(db);
    share(MEAL);
    server.use(
      http.get(apiUrl('/v1/debts/:id/prepaid-cards'), () =>
        HttpResponse.json({ error: { code: 'BAD', message: 'x' } }, { status: 400 }),
      ),
    );
    const { user } = renderAt('/o-que-devo');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar os cartões compartilhados com você.',
    );
    expect(await total()).toHaveTextContent(formatMoney(cents()));
    server.resetHandlers();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await cards()).toHaveLength(1);
  });
});

describe('app reduzido (FE-143, D-039)', () => {
  it('abre direto na conta, sem menu, ciclos nem busca', async () => {
    guest();
    renderAt('/');
    await waitFor(() => expect(path()).toBe('/o-que-devo'));
    await total();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Buscar/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Conta de Caio' })).toBeVisible();
  });

  it.each([`/ciclos/${SEED.cycles.open}`, '/pessoas', '/configuracoes/membros', '/nao-existe'])(
    'endereço do app inteiro (%s) leva à conta',
    async (url) => {
      guest();
      renderAt(url);
      await waitFor(() => expect(path()).toBe('/o-que-devo'));
    },
  );

  it('nas configurações, só o que é da pessoa', async () => {
    guest();
    renderAt('/configuracoes');
    expect(await screen.findByRole('heading', { name: 'Senha' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Membros' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Seus dados' })).not.toBeInTheDocument();
  });

  it('quer usar para si: começa o espaço próprio, e dá para voltar', async () => {
    guest();
    const { user } = renderAt('/o-que-devo');
    await user.click(await screen.findByRole('link', { name: 'Organizar meus gastos' }));
    await waitFor(() => expect(path()).toBe('/bem-vindo'));
    await user.click(await screen.findByRole('button', { name: 'Voltar para o que devo' }));
    await waitFor(() => expect(path()).toBe('/o-que-devo'));
  });

  it('com algo no espaço próprio: o app inteiro, com "O que devo" no menu', async () => {
    guest();
    db.cycles.push(
      ...scoped(CAIO_WS, [makeCycle({ id: mockId('cycle', 140), label: 'dez', status: 'open' })]),
    );
    const { user } = renderAt('/');
    await waitFor(() => expect(path()).toMatch(/^\/ciclos\//));
    const menu = await screen.findByRole('navigation', { name: 'Menu principal' });
    await user.click(await within(menu).findByRole('link', { name: 'O que devo' }));
    await waitFor(() => expect(path()).toBe('/o-que-devo'));
    expect(await total()).toBeVisible();
  });

  it('sem conta com ninguém: o menu não muda', async () => {
    renderAt('/pessoas');
    const menu = await screen.findByRole('navigation', { name: 'Menu principal' });
    expect(within(menu).getByRole('link', { name: 'Pessoas' })).toBeVisible();
    expect(within(menu).queryByRole('link', { name: 'O que devo' })).not.toBeInTheDocument();
  });

  it('o servidor sem /v1/debts: o app inteiro continua', async () => {
    server.use(
      http.get(apiUrl('/v1/debts'), () =>
        HttpResponse.json({ error: { code: 'NOT_FOUND', message: 'x' } }, { status: 404 }),
      ),
    );
    guest();
    renderAt('/');
    await waitFor(() => expect(path()).toBe('/bem-vindo'));
  });
});

describe('de quem são os números (FE-143)', () => {
  it('outro membro vê de quem é a "minha parte", até dizer que entendeu', async () => {
    guest(null);
    db.members.push({ workspace_id: SEED_WS, user_id: CAIO, role: 'editor' });
    db.users.at(-1)!.default_workspace_id = SEED_WS;
    const { user } = renderAt('/pessoas');
    const note = await screen.findByRole('region', { name: 'De quem são os números' });
    expect(note).toHaveTextContent('do ponto de vista de Ana');
    await user.click(within(note).getByRole('button', { name: 'Entendi' }));
    expect(note).not.toBeInTheDocument();
  });

  it('a própria Ana não vê o aviso', async () => {
    renderAt('/pessoas');
    await screen.findByRole('heading', { name: 'Pessoas' });
    expect(screen.queryByRole('region', { name: 'De quem são os números' })).toBeNull();
  });
});
