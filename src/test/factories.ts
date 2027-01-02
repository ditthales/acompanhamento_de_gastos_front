import type { Account } from '@/features/accounts/types';
import type { Category } from '@/features/categories/types';
import type { Cycle, Statement } from '@/features/cycles/types';
import type { InstallmentPlan } from '@/features/installments/types';
import type { Person } from '@/features/people/types';
import type { RecurringTemplate } from '@/features/recurring/types';
import type { Settlement } from '@/features/settlements/types';
import type { SplitRule } from '@/features/split-rules/types';
import type { Transaction } from '@/features/transactions/types';

/**
 * Fábricas de dados (FE-007). Os valores padrão são os exemplos dos contratos do backend; cada
 * fábrica aceita sobrescrita parcial. Sem `id`, gera um novo a cada chamada.
 */

/** Prefixos dos ids, iguais aos dos exemplos do backend (`e4000000-…` = ciclo). */
export const ID_PREFIX = {
  user: '9b000000',
  workspace: '4c000000',
  cycle: 'e4000000',
  account: 'c2000000',
  category: 'd3000000',
  person: 'a1000000',
  splitRule: 'f5000000',
  transaction: '70000000',
  plan: '80000000',
  recurring: '90000000',
  settlement: '50000000',
  statement: '60000000',
  goal: '91000000',
  goalMovement: '92000000',
  prepaidCard: '96000000',
  prepaidMovement: '97000000',
  invitation: '95000000',
  agentGrant: '93000000',
  oauthRequest: '94000000',
  passkey: 'e9000000',
} as const;

export type IdKind = keyof typeof ID_PREFIX;

/** `mockId('cycle', 2)` → `e4000000-0000-4000-8000-000000000002`. UUID v4 válido. */
export function mockId(kind: IdKind, n: number): string {
  return `${ID_PREFIX[kind]}-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

// Começa longe dos ids fixos do seed (1, 2, 3…) para nunca colidir com eles.
const FIRST_GENERATED = 1000;
let sequence = FIRST_GENERATED;

/** Próximo id gerado. `resetFactories()` (no `db.reset()`) volta ao início. */
export function nextId(kind: IdKind): string {
  sequence += 1;
  return mockId(kind, sequence);
}

export function resetFactories(): void {
  sequence = FIRST_GENERATED;
}

/** Usuário dono dos exemplos do backend (Ana). */
export const EXAMPLE_USER_ID = '9b2f6c1e-3a4d-4e5f-8a6b-7c8d9e0f1a2b';

export function makeCycle(overrides: Partial<Cycle> = {}): Cycle {
  return {
    id: overrides.id ?? nextId('cycle'),
    label: 'dez-26-jan-27',
    reference_month: '2026-12-01',
    start_date: '2026-12-05',
    end_date: '2027-01-04',
    status: 'planned',
    notes: null,
    created_at: '2026-12-05T10:00:00Z',
    closed_at: null,
    ...overrides,
  };
}

export function makeAccount(overrides: Partial<Account> = {}): Account {
  return {
    id: overrides.id ?? nextId('account'),
    name: 'Inter',
    kind: 'credit_card',
    institution: 'Banco Inter',
    closing_day: 3,
    due_day: 10,
    credit_limit_cents: 800000,
    color: '#FF7A00',
    sort_order: 1,
    archived_at: null,
    ...overrides,
  };
}

export function makeCategory(overrides: Partial<Category> = {}): Category {
  return {
    id: overrides.id ?? nextId('category'),
    parent_id: null,
    code: 'CF',
    name: 'Comer fora',
    scope: 'expense',
    color: '#E06666',
    sort_order: 7,
    archived_at: null,
    ...overrides,
  };
}

export function makePerson(overrides: Partial<Person> = {}): Person {
  return {
    id: overrides.id ?? nextId('person'),
    name: 'Parceira',
    is_self: false,
    notes: null,
    archived_at: null,
    ...overrides,
  };
}

export function makeSplitRule(overrides: Partial<SplitRule> = {}): SplitRule {
  return {
    id: overrides.id ?? nextId('splitRule'),
    name: 'Casal proporcional à renda',
    method: 'income_proportional',
    archived_at: null,
    participants: [
      {
        person_id: mockId('person', 1),
        person_name: 'Ana',
        is_self: true,
        percent: null,
        income_cents: 900000,
        ratio: 0.6,
      },
      {
        person_id: mockId('person', 2),
        person_name: 'Parceira',
        is_self: false,
        percent: null,
        income_cents: 600000,
        ratio: 0.4,
      },
    ],
    ...overrides,
  };
}

export function makeTransaction(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: overrides.id ?? nextId('transaction'),
    cycle_id: mockId('cycle', 2),
    type: 'expense',
    account_id: mockId('account', 1),
    category_id: mockId('category', 7),
    description: 'Jantar aniversário',
    amount_cents: 24000,
    occurred_on: '2026-12-12',
    due_date: null,
    custom_dates: false,
    custom_amount: false,
    settled_at: null,
    is_settled: false,
    counterparty_person_id: null,
    paid_by_person_id: null,
    split_rule_id: null,
    shares: [],
    my_amount_cents: overrides.amount_cents ?? 24000,
    installment_plan_id: null,
    installment_number: null,
    installments_count: null,
    recurring_template_id: null,
    notes: null,
    created_by: EXAMPLE_USER_ID,
    created_at: '2026-12-12T21:10:00Z',
    updated_at: '2026-12-12T21:10:00Z',
    ...overrides,
  };
}

export function makePlan(overrides: Partial<InstallmentPlan> = {}): InstallmentPlan {
  return {
    id: overrides.id ?? nextId('plan'),
    description: 'Notebook',
    type: 'expense',
    account_id: mockId('account', 1),
    account_name: 'Inter',
    counterparty_person_id: null,
    counterparty_person_name: null,
    due_day: null,
    category_id: mockId('category', 4),
    split_rule_id: null,
    shares: [],
    installment_amount_cents: 28063,
    first_installment_amount_cents: null,
    installments_count: 12,
    first_reference_month: '2026-07-01',
    last_reference_month: '2027-06-01',
    total_amount_cents: 336751,
    purchase_date: '2026-07-02',
    cancelled_at: null,
    status: {
      reference_month: '2026-12-01',
      state: 'active',
      current_number: 6,
      remaining: 6,
      outstanding_cents: 168378,
      my_ratio: 1,
      my_installment_cents: 28063,
      my_outstanding_cents: 168378,
      responsibility: 'mine',
    },
    ...overrides,
  };
}

export function makeRecurring(overrides: Partial<RecurringTemplate> = {}): RecurringTemplate {
  return {
    id: overrides.id ?? nextId('recurring'),
    type: 'expense',
    description: 'Condomínio',
    amount_cents: 65000,
    account_id: mockId('account', 3),
    category_id: mockId('category', 2),
    counterparty_person_id: null,
    split_rule_id: null,
    shares: [],
    day_of_month: 10,
    interval_unit: 'month',
    interval_count: 1,
    anchor_on: null,
    next_on: null,
    starts_on_month: '2026-01-01',
    ends_on_month: null,
    archived_at: null,
    is_active_now: true,
    ...overrides,
  };
}

export function makeSettlement(overrides: Partial<Settlement> = {}): Settlement {
  return {
    id: overrides.id ?? nextId('settlement'),
    person_id: mockId('person', 2),
    person_name: 'Parceira',
    cycle_id: mockId('cycle', 2),
    account_id: mockId('account', 3),
    amount_cents: 20000,
    settled_on: '2026-12-14',
    notes: 'Pix',
    created_at: '2026-12-14T18:00:00Z',
    ...overrides,
  };
}

export function makeStatement(overrides: Partial<Statement> = {}): Statement {
  return {
    id: overrides.id ?? nextId('statement'),
    account_id: mockId('account', 1),
    account_name: 'Inter',
    closing_date: '2027-01-03',
    due_date: '2027-01-10',
    custom_dates: false,
    amount_cents: 0,
    transactions_count: 0,
    settled_at: null,
    settled_amount_cents: null,
    pending_cents: overrides.amount_cents ?? 0,
    status: 'open',
    carried_in_cents: 0,
    carried_out_cents: 0,
    closed_on: null,
    projected_cents: overrides.amount_cents ?? 0,
    ...overrides,
  };
}
