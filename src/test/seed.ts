import type { AuthResponse, MeResponse } from '@/features/auth/types';
import type { AuditChange, AuditEvent } from '@/features/audit/types';
import type { PrepaidMovement } from '@/features/prepaid/types';
import type { Db, DbGoal, DbPrepaidCard } from './db';
import {
  EXAMPLE_USER_ID,
  makeAccount,
  makeCategory,
  makeCycle,
  makePerson,
  makePlan,
  makeRecurring,
  makeSettlement,
  makeSplitRule,
  makeStatement,
  makeTransaction,
  mockId,
} from './factories';
import { addDays, defaultLabel, parseIsoDate, todayIn } from '@/lib/dates';

/**
 * Cenário dos mocks (FE-007), o mesmo no navegador (`VITE_USE_MOCKS=true`) e no começo de cada
 * teste: Ana logada, 3 ciclos (fechado, atual e planejado), cartões Inter e Nubank, conta
 * corrente, Parceira e Mãe, regra 60/40 e alguns lançamentos no ciclo atual.
 */

/** Workspace pessoal da Ana. */
export const SEED_WS = '4c1d2e3f-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
/** Workspace de outra pessoa em que a Ana é `viewer`. */
export const SHARED_WS = '7e8f9a0b-1c2d-4e3f-8a4b-5c6d7e8f9a0b';
/** Senha da Ana nos mocks. */
export const SEED_PASSWORD = 'uma-senha-longa';

/** Ids fixos do cenário, para os testes não dependerem da ordem. */
export const SEED = {
  user: EXAMPLE_USER_ID,
  cycles: { closed: mockId('cycle', 1), open: mockId('cycle', 2), planned: mockId('cycle', 3) },
  accounts: {
    inter: mockId('account', 1),
    nubank: mockId('account', 2),
    checking: mockId('account', 3),
  },
  people: {
    self: mockId('person', 1),
    partner: mockId('person', 2),
    mother: mockId('person', 3),
    friend: mockId('person', 5),
  },
  splitRule: mockId('splitRule', 1),
} as const;

const cat = (n: number) => mockId('category', n);

/** `GET /v1/me` (BE-015) da Ana no começo do cenário. */
export const mockMe: MeResponse = {
  id: SEED.user,
  email: 'ana@exemplo.com',
  display_name: 'Ana',
  locale: 'pt-BR',
  timezone: 'America/Sao_Paulo',
  email_verified_at: '2026-12-01T12:00:00Z',
  is_demo: false,
  workspaces: [
    { id: SEED_WS, name: 'Minhas finanças', currency: 'BRL', role: 'owner', archived_at: null },
    {
      id: SHARED_WS,
      name: 'Finanças da família',
      currency: 'BRL',
      role: 'viewer',
      archived_at: null,
    },
  ],
  default_workspace_id: SEED_WS,
};

/** Token de acesso da Ana nos mocks. */
export const MOCK_ACCESS_TOKEN = 'mock-access-token';

/** Resposta de login e cadastro (BE-011, BE-012) da Ana. */
export const mockAuthResponse: AuthResponse = {
  access_token: MOCK_ACCESS_TOKEN,
  token_type: 'Bearer',
  expires_in: 900,
  user: {
    id: mockMe.id,
    email: mockMe.email,
    display_name: mockMe.display_name,
    locale: mockMe.locale,
    timezone: mockMe.timezone,
    email_verified_at: mockMe.email_verified_at,
    is_demo: mockMe.is_demo,
  },
  default_workspace_id: SEED_WS,
};

/** Os 3 ciclos do cenário: um fechado, o atual e um planejado. */
export function seedCycles() {
  return [
    makeCycle({
      id: SEED.cycles.closed,
      label: 'nov-dez-26',
      reference_month: '2026-11-01',
      start_date: '2026-11-05',
      end_date: '2026-12-04',
      status: 'closed',
      created_at: '2026-11-05T10:00:00Z',
      closed_at: '2026-12-05T09:00:00Z',
    }),
    makeCycle({
      id: SEED.cycles.open,
      label: 'dez-26-jan-27',
      reference_month: '2026-12-01',
      start_date: '2026-12-05',
      end_date: '2027-01-04',
      status: 'open',
    }),
    makeCycle({
      id: SEED.cycles.planned,
      label: 'jan-fev-27',
      reference_month: '2027-01-01',
      start_date: '2027-01-05',
      end_date: '2027-02-04',
      status: 'planned',
      created_at: '2026-12-10T10:00:00Z',
    }),
  ];
}

export function seed(db: Db): void {
  const ws = SEED_WS;
  const add = <T extends object>(items: T[]) =>
    items.map((item) => ({ ...item, workspace_id: ws }));
  const { cycles, accounts, people } = SEED;

  db.auth = { signedIn: true, userId: SEED.user };
  db.users = [
    { ...mockAuthResponse.user, password: SEED_PASSWORD },
    {
      id: mockId('user', 2),
      email: 'bia@exemplo.com',
      display_name: 'Bia',
      locale: 'pt-BR',
      timezone: 'America/Sao_Paulo',
      email_verified_at: '2026-12-01T12:00:00Z',
      is_demo: false,
      password: SEED_PASSWORD,
    },
  ];
  db.workspaces = [
    { id: SEED_WS, name: 'Minhas finanças', currency: 'BRL', created_at: '2026-12-01T12:00:00Z' },
    {
      id: SHARED_WS,
      name: 'Finanças da família',
      currency: 'BRL',
      created_at: '2026-12-02T12:00:00Z',
    },
  ];
  db.members = [
    { workspace_id: SEED_WS, user_id: SEED.user, role: 'owner' },
    { workspace_id: SHARED_WS, user_id: mockId('user', 2), role: 'owner' },
    { workspace_id: SHARED_WS, user_id: SEED.user, role: 'viewer' },
  ];

  db.cycles = add(seedCycles());

  db.accounts = add([
    makeAccount({ id: accounts.inter }),
    makeAccount({
      id: accounts.nubank,
      name: 'Nubank',
      institution: 'Nubank',
      closing_day: 5,
      due_day: 12,
      credit_limit_cents: 1200000,
      color: '#820AD1',
      sort_order: 2,
    }),
    makeAccount({
      id: accounts.checking,
      name: 'Conta corrente',
      kind: 'checking',
      institution: 'Banco Inter',
      closing_day: null,
      due_day: null,
      credit_limit_cents: null,
      color: '#4A86E8',
      sort_order: 3,
    }),
  ]);

  db.categories = add([
    makeCategory({ id: cat(1), code: 'MC', name: 'Mercado', color: '#93C47D', sort_order: 1 }),
    makeCategory({ id: cat(2), code: 'CA', name: 'Casa', color: '#6FA8DC', sort_order: 2 }),
    makeCategory({ id: cat(3), code: 'T', name: 'Transporte', color: '#F6B26B', sort_order: 6 }),
    makeCategory({ id: cat(4), code: 'CO', name: 'Compras', color: '#8E7CC3', sort_order: 4 }),
    makeCategory({ id: cat(5), code: 'V', name: 'Viagem', color: '#76A5AF', sort_order: 5 }),
    makeCategory({ id: cat(7) }),
    makeCategory({
      id: cat(10),
      parent_id: cat(3),
      code: 'TG',
      name: 'Gasolina',
      color: '#F6B26B',
      sort_order: 0,
    }),
    makeCategory({
      id: cat(11),
      parent_id: cat(3),
      code: 'TU',
      name: 'Uber',
      color: '#F6B26B',
      sort_order: 1,
    }),
    makeCategory({
      id: cat(14),
      code: 'ME',
      name: 'Mesada',
      scope: 'income',
      color: '#FFD966',
      sort_order: 14,
    }),
    makeCategory({
      id: cat(15),
      code: 'SA',
      name: 'Salário',
      scope: 'income',
      color: '#FFD966',
      sort_order: 15,
    }),
  ]);

  db.people = add([
    makePerson({ id: people.self, name: 'Ana', is_self: true }),
    // Os saldos totais (BE-023) saem das partes e dos acertos: Parceira R$ 682,10, Mãe R$ 450,00.
    makePerson({ id: people.partner, name: 'Parceira' }),
    makePerson({ id: people.mother, name: 'Mãe' }),
    // Me emprestou R$ 30,00: saldo negativo no ciclo atual, "Pagar a Bruno" (FE-080).
    makePerson({ id: people.friend, name: 'Bruno' }),
  ]);
  db.people.push({
    ...makePerson({ id: mockId('person', 4), name: 'Ana', is_self: true }),
    workspace_id: SHARED_WS,
  });

  db.splitRules = add([makeSplitRule({ id: SEED.splitRule })]);

  db.transactions = add([
    makeTransaction({
      id: mockId('transaction', 1),
      split_rule_id: SEED.splitRule,
      shares: [{ person_id: people.partner, person_name: 'Parceira', amount_cents: 9600 }],
      my_amount_cents: 14400,
    }),
    makeTransaction({
      id: mockId('transaction', 2),
      account_id: accounts.nubank,
      category_id: cat(1),
      description: 'Mercado',
      amount_cents: 45230,
      my_amount_cents: 45230,
      occurred_on: '2026-12-08',
      created_at: '2026-12-08T19:00:00Z',
      updated_at: '2026-12-08T19:00:00Z',
    }),
    makeTransaction({
      id: mockId('transaction', 3),
      account_id: accounts.checking,
      category_id: cat(2),
      description: 'Condomínio',
      amount_cents: 65000,
      my_amount_cents: 65000,
      occurred_on: '2026-12-05',
      due_date: '2026-12-10',
      recurring_template_id: mockId('recurring', 1),
      created_at: '2026-12-05T10:00:00Z',
      updated_at: '2026-12-05T10:00:00Z',
    }),
    makeTransaction({
      id: mockId('transaction', 4),
      category_id: cat(11),
      description: 'Uber mãe',
      amount_cents: 2350,
      shares: [{ person_id: people.mother, person_name: 'Mãe', amount_cents: 2350 }],
      my_amount_cents: 0,
      occurred_on: '2026-12-13',
      created_at: '2026-12-13T08:30:00Z',
      updated_at: '2026-12-13T08:30:00Z',
    }),
    makeTransaction({
      id: mockId('transaction', 5),
      type: 'income',
      account_id: accounts.checking,
      category_id: cat(15),
      description: 'Salário',
      amount_cents: 900000,
      my_amount_cents: 900000,
      occurred_on: '2026-12-05',
      settled_at: '2026-12-05T12:00:00Z',
      is_settled: true,
      created_at: '2026-12-05T12:00:00Z',
      updated_at: '2026-12-05T12:00:00Z',
    }),
    makeTransaction({
      id: mockId('transaction', 6),
      cycle_id: cycles.closed,
      account_id: accounts.nubank,
      category_id: cat(1),
      description: 'Mercado',
      amount_cents: 38000,
      my_amount_cents: 38000,
      occurred_on: '2026-11-20',
      is_settled: true,
      created_at: '2026-11-20T19:00:00Z',
      updated_at: '2026-11-20T19:00:00Z',
    }),
    // Partes do ciclo fechado, para o extrato (BE-103) ter saldo de um mês anterior.
    makeTransaction({
      id: mockId('transaction', 7),
      cycle_id: cycles.closed,
      account_id: accounts.nubank,
      category_id: cat(5),
      description: 'Pousada na serra',
      amount_cents: 196525,
      split_rule_id: SEED.splitRule,
      shares: [{ person_id: people.partner, person_name: 'Parceira', amount_cents: 78610 }],
      my_amount_cents: 117915,
      occurred_on: '2026-11-14',
      is_settled: true,
      created_at: '2026-11-14T12:00:00Z',
      updated_at: '2026-11-14T12:00:00Z',
    }),
    makeTransaction({
      id: mockId('transaction', 8),
      cycle_id: cycles.closed,
      account_id: accounts.nubank,
      category_id: cat(4),
      description: 'Óculos da mãe',
      amount_cents: 42650,
      shares: [{ person_id: people.mother, person_name: 'Mãe', amount_cents: 42650 }],
      my_amount_cents: 0,
      occurred_on: '2026-11-18',
      is_settled: true,
      created_at: '2026-11-18T12:00:00Z',
      updated_at: '2026-11-18T12:00:00Z',
    }),
  ]);

  db.statements = add([
    {
      ...makeStatement({ id: mockId('statement', 1), amount_cents: 26350, transactions_count: 2 }),
      cycle_id: cycles.open,
    },
    {
      ...makeStatement({
        id: mockId('statement', 2),
        account_id: accounts.nubank,
        account_name: 'Nubank',
        closing_date: '2027-01-05',
        due_date: '2027-01-12',
        amount_cents: 45230,
        transactions_count: 1,
      }),
      cycle_id: cycles.open,
    },
  ]);

  db.plans = add([
    makePlan({ id: mockId('plan', 1) }),
    makePlan({
      id: mockId('plan', 2),
      description: 'Sofá',
      account_id: accounts.nubank,
      account_name: 'Nubank',
      category_id: cat(2),
      installment_amount_cents: 45000,
      installments_count: 10,
      first_reference_month: '2026-03-01',
      last_reference_month: '2026-12-01',
      total_amount_cents: 450000,
      purchase_date: '2026-02-20',
    }),
    makePlan({
      id: mockId('plan', 3),
      description: 'Celular',
      installment_amount_cents: 32500,
      installments_count: 4,
      first_reference_month: '2026-01-01',
      last_reference_month: '2026-04-01',
      total_amount_cents: 130000,
      purchase_date: '2025-12-28',
    }),
  ]);
  db.recurring = add([makeRecurring({ id: mockId('recurring', 1) })]);
  db.settlements = add([
    makeSettlement({
      id: mockId('settlement', 1),
      cycle_id: cycles.closed,
      settled_on: '2026-12-01',
    }),
    makeSettlement({
      id: mockId('settlement', 90),
      person_id: people.friend,
      person_name: 'Bruno',
      amount_cents: 3000,
      settled_on: '2026-12-09',
      created_at: '2026-12-09T18:00:00Z',
    }),
  ]);
}

/** A Laís do exemplo da FE-084, criada por `seedCarriedDebt`. */
export const CARRIED_PERSON = mockId('person', 6);

/**
 * Dívida que passou de um ciclo para o outro (FE-084): Laís ficou devendo R$ 900,00 no ciclo fechado,
 * que foram para o atual, onde ela tem R$ 500,00 em compras. Fica fora do `seed` para não mudar os
 * totais dos outros testes; no navegador, entra junto com ele.
 */
export function seedCarriedDebt(db: Db): void {
  const { cycles, accounts } = SEED;
  const share = (amount_cents: number) => ({
    amount_cents,
    my_amount_cents: 0,
    shares: [{ person_id: CARRIED_PERSON, person_name: 'Laís', amount_cents }],
  });
  db.people.push({
    ...makePerson({ id: CARRIED_PERSON, name: 'Laís' }),
    workspace_id: SEED_WS,
  });
  db.transactions.push(
    {
      ...makeTransaction({
        id: mockId('transaction', 90),
        cycle_id: cycles.closed,
        account_id: accounts.checking,
        description: 'Passagens',
        occurred_on: '2026-11-20',
        is_settled: true,
        ...share(230000),
      }),
      workspace_id: SEED_WS,
    },
    {
      ...makeTransaction({
        id: mockId('transaction', 91),
        cycle_id: cycles.open,
        account_id: accounts.checking,
        description: 'Ingressos',
        occurred_on: '2026-12-11',
        is_settled: true,
        ...share(50000),
      }),
      workspace_id: SEED_WS,
    },
  );
  db.settlements.push({
    ...makeSettlement({
      id: mockId('settlement', 90),
      cycle_id: cycles.closed,
      person_id: CARRIED_PERSON,
      amount_cents: 140000,
    }),
    workspace_id: SEED_WS,
  });
  db.carryovers.push({
    workspace_id: SEED_WS,
    from_cycle_id: cycles.closed,
    to_cycle_id: cycles.open,
    person_id: CARRIED_PERSON,
    account_id: null,
    amount_cents: 90000,
  });
}

/**
 * Orçamentos (M8): Transporte e Uber com limite, Mercado perto dele e Comer fora com um limite só do
 * ciclo atual. Fica fora do `seed`, como a dívida acima; no navegador, entra junto.
 */
export function seedBudgets(db: Db): void {
  const limit = (category: number, amount_cents: number, cycle_id: string | null = null) => ({
    workspace_id: SEED_WS,
    category_id: cat(category),
    cycle_id,
    amount_cents,
  });
  db.budgets = [
    limit(1, 50000),
    limit(2, 60000),
    limit(3, 60000),
    limit(11, 15000),
    limit(7, 20000),
    limit(7, 30000, SEED.cycles.open),
  ];
}

/** O orçamento geral (FE-180), junto dos de categoria, e dois gastos que contam nele. Só no navegador. */
export function seedGeneralBudget(db: Db): void {
  db.budgets.push({
    workspace_id: SEED_WS,
    category_id: null,
    cycle_id: null,
    amount_cents: 80000,
  });
  const spend = (n: number, description: string, amount_cents: number, occurred_on: string) =>
    db.transactions.push({
      ...makeTransaction({
        id: mockId('transaction', n),
        category_id: null,
        description,
        amount_cents,
        occurred_on,
      }),
      workspace_id: SEED_WS,
    });
  spend(280, 'Farmácia', 8640, '2026-12-14');
  spend(281, 'Presente do Bruno', 12000, '2026-12-18');
}

/**
 * Reservas (M8): uma a caminho com um aporte, uma sem aporte mensal, uma com o alvo atingido e uma
 * arquivada. Fica fora do `seed`; no navegador, entra junto com ele.
 */
export function seedGoals(db: Db): void {
  const goal = (n: number, fields: Partial<DbGoal> & Pick<DbGoal, 'name' | 'target_cents'>) => ({
    workspace_id: SEED_WS,
    id: mockId('goal', n),
    initial_balance_cents: 0,
    monthly_contribution_cents: 0,
    target_date: null,
    color: null,
    notes: null,
    archived_at: null,
    ...fields,
  });
  db.goals = [
    goal(1, {
      name: 'Reserva de emergência',
      target_cents: 1000000,
      initial_balance_cents: 50000,
      monthly_contribution_cents: 50000,
    }),
    goal(2, { name: 'Viagem', target_cents: 600000, initial_balance_cents: 100000 }),
    goal(3, {
      name: 'Notebook',
      target_cents: 400000,
      initial_balance_cents: 400000,
      monthly_contribution_cents: 20000,
      color: '#820AD1',
    }),
    goal(4, {
      name: 'Bicicleta',
      target_cents: 200000,
      initial_balance_cents: 30000,
      archived_at: '2026-11-20T12:00:00Z',
    }),
  ];
  const movement = (
    n: number,
    amount_cents: number,
    occurred_on: string,
    cycle_id: string,
    goal = 1,
  ) => ({
    workspace_id: SEED_WS,
    id: mockId('goalMovement', n),
    goal_id: mockId('goal', goal),
    kind: 'transfer' as const,
    cycle_id,
    amount_cents,
    occurred_on,
    notes: amount_cents < 0 ? 'Conserto do carro' : null,
    created_at: `${occurred_on}T12:00:00Z`,
  });
  // Emergência: somam R$ 500,00 e, com o saldo inicial, dão R$ 1.000,00. Viagem: aporte em parte.
  db.goalMovements = [
    movement(1, 50000, '2026-11-10', SEED.cycles.closed),
    movement(2, 70000, '2026-12-08', SEED.cycles.open),
    movement(3, -70000, '2026-12-12', SEED.cycles.open),
    movement(4, 20000, '2026-12-09', SEED.cycles.open, 2),
  ];
  const plan = (goal: number, planned_cents: number) => ({
    workspace_id: SEED_WS,
    goal_id: mockId('goal', goal),
    cycle_id: SEED.cycles.open,
    planned_cents,
  });
  db.goalPlans = [plan(1, 50000), plan(2, 50000)];
}

/**
 * Cartões pré-pagos (FE-165): um com valor por dia, um sem recarga, um com a recarga atrasada e um
 * arquivado. As datas partem de hoje, para as situações valerem em qualquer dia. Fica fora do `seed`; no
 * navegador, entra junto com ele.
 */
export function seedPrepaid(db: Db, today = todayIn('America/Sao_Paulo')): void {
  const dayOf = (offset: number) => parseIsoDate(addDays(today, offset)).day;
  const card = (n: number, fields: Partial<DbPrepaidCard> & Pick<DbPrepaidCard, 'name'>) => ({
    workspace_id: SEED_WS,
    id: mockId('prepaidCard', n),
    color: null,
    topup_cents: null,
    topup_day: null,
    archived_at: null,
    ...fields,
  });
  db.prepaidCards = [
    card(1, { name: 'Refeição', color: '#11C76F', topup_cents: 80000, topup_day: dayOf(5) }),
    card(2, { name: 'Alimentação', color: '#FF7A00' }),
    card(3, { name: 'Combustível', color: '#4A86E8', topup_cents: 30000, topup_day: dayOf(-2) }),
    card(4, { name: 'Cultura', archived_at: `${addDays(today, -30)}T12:00:00Z` }),
  ];
  let n = 0;
  const movement = (
    card: number,
    kind: PrepaidMovement['kind'],
    amount_cents: number,
    offset: number,
    description: string | null = null,
  ) => {
    n += 1;
    const occurred_on = addDays(today, offset);
    return {
      workspace_id: SEED_WS,
      id: mockId('prepaidMovement', n),
      card_id: mockId('prepaidCard', card),
      kind,
      amount_cents,
      occurred_on,
      description,
      created_at: `${occurred_on}T12:00:00.${String(n).padStart(3, '0')}Z`,
    };
  };
  // Refeição: R$ 420,00 hoje, para 5 dias. Alimentação: R$ 300,00. Combustível: R$ 35,50.
  db.prepaidMovements = [
    movement(1, 'opening', 12000, -40),
    movement(1, 'topup', 80000, -25),
    movement(1, 'spend', -34500, -12, 'Almoço de aniversário'),
    movement(1, 'spend', -9000, -9),
    movement(1, 'adjustment', -2000, -7),
    movement(1, 'spend', -4500, 0, 'Almoço'),
    movement(2, 'opening', 30000, -7),
    movement(3, 'opening', 30000, -20),
    movement(3, 'spend', -26450, -4, 'Posto'),
    movement(4, 'opening', 1500, -60),
  ];
}

/**
 * Dez ciclos fechados antes dos do `seed`, para comparar (FE-121): salário, mercado, casa e comer fora,
 * com valores fixos que sobem e descem. Fica fora do `seed`; no navegador, entra junto com ele.
 */
export function seedHistory(db: Db): void {
  const amounts: [string, number, number[]][] = [
    ['Salário', 15, [820, 820, 820, 850, 850, 850, 850, 900, 900, 900]],
    ['Mercado', 1, [110, 124, 98, 131, 120, 142, 118, 125, 137, 129]],
    ['Aluguel', 2, [210, 210, 210, 210, 210, 225, 225, 225, 225, 225]],
    ['Restaurantes', 7, [45, 38, 62, 51, 70, 44, 58, 95, 61, 48]],
    ['Viagem de férias', 5, [0, 0, 0, 0, 310, 480, 0, 0, 0, 0]],
    ['Gasolina', 10, [32, 35, 28, 40, 55, 30, 33, 36, 31, 34]],
  ];
  for (let n = 0; n < 10; n += 1) {
    const start = `2026-${String(n + 1).padStart(2, '0')}-05`;
    const end = `2026-${String(n + 2).padStart(2, '0')}-04`;
    const id = mockId('cycle', 100 + n);
    db.cycles.push({
      ...makeCycle({
        id,
        label: defaultLabel(start, end),
        reference_month: `${start.slice(0, 7)}-01`,
        start_date: start,
        end_date: end,
        status: 'closed',
        closed_at: `${end}T12:00:00Z`,
      }),
      workspace_id: SEED_WS,
    });
    amounts.forEach(([description, category, values], i) => {
      const cents = values[n]! * 1000;
      if (cents === 0) return;
      db.transactions.push({
        ...makeTransaction({
          id: mockId('transaction', 300 + n * 10 + i),
          cycle_id: id,
          type: category === 15 ? 'income' : 'expense',
          account_id: SEED.accounts.checking,
          category_id: cat(category),
          description,
          amount_cents: cents,
          my_amount_cents: cents,
          occurred_on: start,
          is_settled: true,
          created_at: `${start}T12:00:00Z`,
        }),
        workspace_id: SEED_WS,
      });
    });
  }
}

const DAY_MS = 86_400_000;
const daysFromNow = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString();

/** Bia lança no espaço da Ana, a Mãe só vê o que deve, e há dois convites sem resposta (FE-141). */
export function seedMembers(db: Db): void {
  const bia = mockId('user', 2);
  const maria = mockId('user', 3);
  db.users.push({
    ...db.users[0]!,
    id: maria,
    display_name: 'Maria',
    email: 'maria@exemplo.com',
  });
  db.members.push({
    workspace_id: SEED_WS,
    user_id: bia,
    role: 'editor',
    joined_at: '2026-12-10T12:00:00Z',
  });
  db.personLinks.push(
    { person_id: SEED.people.partner, user_id: bia },
    { person_id: SEED.people.mother, user_id: maria },
  );
  const invitation = {
    workspace_id: SEED_WS,
    person_id: null,
    invited_by: SEED.user,
    access: 'viewer' as const,
  };
  db.invitations.push(
    {
      ...invitation,
      id: mockId('invitation', 1),
      email: 'caio@exemplo.com',
      created_at: daysFromNow(-2),
      expires_at: daysFromNow(5),
      token: 'convite-do-caio',
    },
    {
      ...invitation,
      id: mockId('invitation', 2),
      email: 'duda@exemplo.com',
      access: 'editor',
      created_at: daysFromNow(-9),
      expires_at: daysFromNow(-2),
      token: 'convite-da-duda',
    },
  );
}

/**
 * Acessos de agentes (FE-122): um autorizado por OAuth e em uso, um token vencendo que nunca foi usado
 * e o de outra pessoa do espaço. As datas contam a partir de hoje. Só no navegador.
 */
export function seedAgents(db: Db): void {
  const grant = {
    scopes: ['finance:read' as const],
    user_id: SEED.user,
    user_name: 'Ana',
    workspace_id: SEED_WS,
  };
  db.agentGrants = [
    {
      ...grant,
      id: mockId('agentGrant', 1),
      kind: 'oauth',
      name: 'Claude',
      created_at: daysFromNow(-40),
      expires_at: daysFromNow(30),
      last_used_at: daysFromNow(0),
    },
    {
      ...grant,
      id: mockId('agentGrant', 2),
      kind: 'token',
      name: 'Claude Code do notebook',
      created_at: daysFromNow(-25),
      expires_at: daysFromNow(5),
      last_used_at: null,
    },
    {
      ...grant,
      id: mockId('agentGrant', 3),
      kind: 'token',
      name: 'Assistente da casa',
      user_id: mockId('user', 2),
      user_name: 'Bia',
      created_at: daysFromNow(-60),
      expires_at: daysFromNow(120),
      last_used_at: daysFromNow(-9),
    },
  ];
}

/** Pedido do Claude à espera de resposta (FE-123): `/autorizar?request=<id>`, com o id daqui. */
export function seedOAuthRequest(db: Db, overrides: Partial<Db['oauthRequests'][number]> = {}) {
  const request: Db['oauthRequests'][number] = {
    id: mockId('oauthRequest', 1),
    workspace_id: SEED_WS,
    client_name: 'Claude',
    client_host: 'claude.ai',
    redirect_host: 'claude.ai',
    redirect_uri: 'https://claude.ai/api/mcp/auth_callback?state=abc',
    scopes: ['finance:read'],
    idle_days: 30,
    expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
    ...overrides,
  };
  db.oauthRequests = [request];
  return request;
}

type ChangeInput = Pick<AuditChange, 'table' | 'action' | 'row_id' | 'item'> &
  Partial<Pick<AuditChange, 'before' | 'after'>>;

let auditId = 9000;
/** Uma linha do histórico, com `before` e `after` nulos se não vierem. */
export const auditChange = (change: ChangeInput): AuditChange => ({
  id: auditId--,
  before: null,
  after: null,
  ...change,
});

/** Um evento do histórico feito pela Ana no app, mudado por `fields`. */
export const auditEvent = (
  changes: ChangeInput[],
  { at = '2026-12-20T17:32:00Z', ...fields }: Partial<Omit<AuditEvent, 'changes'>> = {},
): AuditEvent => ({
  at,
  source: 'app',
  user: { id: SEED.user, name: 'Ana' },
  agent: null,
  request_id: 'mock',
  ...fields,
  changes: changes.map(auditChange),
});

/**
 * Histórico (FE-130) de alguns dias: valor corrigido, vários campos de uma vez, ciclo fechado com o que
 * passou adiante, parcelamento, fatura, outra pessoa, um agente, o sistema e um lançamento excluído. Fica
 * fora do `seed`; no navegador, entra junto com ele.
 */
export function seedAudit(db: Db): void {
  const { cycles, accounts, people } = SEED;
  const market = {
    table: 'transactions',
    row_id: mockId('transaction', 2),
    item: { description: 'Mercado', type: 'expense', cycle_id: cycles.open },
  } as const;
  const bia = { id: mockId('user', 2), name: 'Bia' };
  // No calendário da Ana: entre 21h e meia-noite, o dia em UTC já é o seguinte.
  const today = todayIn(mockMe.timezone);
  const at = (days: number, time: string) =>
    new Date(`${addDays(today, -days)}T${time}:00-03:00`).toISOString();
  const carried = (person_id: string | null, account_id: string | null, amount_cents: number) => {
    const link = { from_cycle_id: cycles.closed, to_cycle_id: cycles.open };
    return {
      table: 'balance_carryovers',
      action: 'INSERT',
      row_id: mockId('statement', 70),
      item: { person_id, account_id, ...link },
      after: { ...(person_id ? { person_id } : { account_id }), ...link, amount_cents },
    } as const;
  };
  const installment = (n: number, cycle_id: string) =>
    ({
      table: 'transactions',
      action: 'INSERT',
      row_id: mockId('transaction', 70 + n),
      item: { description: 'Geladeira', type: 'expense', cycle_id },
      after: {
        description: 'Geladeira',
        type: 'expense',
        cycle_id,
        account_id: accounts.nubank,
        amount_cents: 32000,
        installment_number: n,
        occurred_on: '2026-12-15',
      },
    }) as const;

  db.auditEvents = [
    auditEvent(
      [
        {
          ...market,
          action: 'UPDATE',
          before: { amount_cents: 4890 },
          after: { amount_cents: 45230 },
        },
      ],
      { at: at(0, '00:12') },
    ),
    auditEvent(
      [
        {
          ...market,
          action: 'UPDATE',
          before: { category_id: cat(4), due_date: null, notes: null },
          after: { category_id: cat(1), due_date: '2027-01-12', notes: 'Compras da ceia' },
        },
        {
          table: 'transaction_shares',
          action: 'INSERT',
          row_id: market.row_id,
          item: { person_id: people.partner, description: 'Mercado' },
          after: { person_id: people.partner, amount_cents: 2000 },
        },
      ],
      { at: at(0, '00:05') },
    ),
    auditEvent(
      [
        carried(CARRIED_PERSON, null, 90000),
        carried(people.mother, null, 42650),
        carried(null, accounts.inter, 15000),
        {
          table: 'cycles',
          action: 'UPDATE',
          row_id: cycles.closed,
          item: { label: 'nov-dez-26' },
          before: { status: 'open', closed_at: null },
          after: { status: 'closed', closed_at: at(1, '19:40') },
        },
      ],
      { at: at(1, '19:40') },
    ),
    auditEvent(
      [
        {
          table: 'installment_plans',
          action: 'INSERT',
          row_id: mockId('plan', 70),
          item: { description: 'Geladeira', type: 'expense' },
          after: {
            description: 'Geladeira',
            type: 'expense',
            account_id: accounts.nubank,
            category_id: cat(2),
            installments_count: 10,
            installment_amount_cents: 32000,
            first_reference_month: '2026-12-01',
          },
        },
        installment(1, cycles.open),
        installment(2, cycles.planned),
      ],
      { at: at(1, '12:20'), user: bia },
    ),
    auditEvent(
      [
        {
          table: 'account_statements',
          action: 'UPDATE',
          row_id: mockId('statement', 2),
          item: { account_id: accounts.nubank, cycle_id: cycles.closed },
          before: { settled_at: null, settled_amount_cents: null },
          after: { settled_at: at(4, '10:02'), settled_amount_cents: 277175 },
        },
      ],
      { at: at(4, '10:02') },
    ),
    auditEvent(
      [
        {
          table: 'budgets',
          action: 'UPDATE',
          row_id: mockId('statement', 71),
          item: { category_id: cat(1), cycle_id: null },
          before: { amount_cents: 40000 },
          after: { amount_cents: 50000 },
        },
      ],
      {
        at: at(4, '09:48'),
        source: 'agent',
        agent: { id: mockId('agentGrant', 1), name: 'Claude' },
      },
    ),
    auditEvent(
      [
        {
          table: 'transactions',
          action: 'DELETE',
          row_id: mockId('transaction', 80),
          item: { description: 'Cinema', type: 'expense', cycle_id: cycles.closed },
          before: {
            description: 'Cinema',
            type: 'expense',
            cycle_id: cycles.closed,
            amount_cents: 6400,
            occurred_on: '2026-11-22',
          },
        },
      ],
      { at: at(6, '03:00'), source: 'system', user: null },
    ),
  ].map((event) => ({ ...event, workspace_id: SEED_WS }));
}
