import { describe, expect, it } from 'vitest';
import { auditEvent, SEED } from '@/test/seed';
import { mockId } from '@/test/factories';
import { AUDIT_TYPES } from '../lib/audit-filters';
import {
  cycleLabelsIn,
  describeChange,
  type Described,
  type FieldChange,
} from '../lib/describe-change';
import type { AuditChange, AuditEvent, AuditTable } from '../types';

const { cycles, accounts, people } = SEED;
const category = mockId('category', 1);
const other = mockId('category', 2);

const lookup = (names: Record<string, string>) => (id: string) => names[id];
const context = {
  timeZone: 'America/Sao_Paulo',
  names: {
    person: lookup({ [people.partner]: 'Laís', [people.mother]: 'Mãe' }),
    account: lookup({ [accounts.inter]: 'Inter' }),
    category: lookup({ [category]: 'Mercado', [other]: 'Lazer' }),
    cycle: lookup({ [cycles.closed]: 'nov-26', [cycles.open]: 'dez-26' }),
    rule: lookup({}),
  },
};

const value = ({ label, before, after }: FieldChange) =>
  `${label ? `${label}: ` : ''}${[before, after].filter((v) => v !== null).join(' → ')}`;
const line = ({ text, headline }: Described) =>
  (headline ? `${text} | ${value(headline)}` : text).replaceAll('\u00a0', ' ');
const fields = (d: Described) => d.fields.map((f) => value(f).replaceAll('\u00a0', ' '));

type Input = Parameters<typeof auditEvent>[0][number];
const row = '99999999-9999-4999-8999-999999999999';
const change = (
  table: AuditTable,
  action: AuditChange['action'],
  item: Input['item'],
  before: Input['before'] = null,
  after: Input['after'] = null,
): Input => ({ table, action, row_id: row, item, before, after });
const run = (...changes: Input[]) => describeChange(auditEvent(changes), context);

const cycle_id = cycles.open;
const person_id = people.partner;
const expense = { description: 'Feira', type: 'expense', cycle_id };
const moved = { person_id, account_id: null, from_cycle_id: cycles.closed, to_cycle_id: cycle_id };
const card = { ...moved, person_id: null, account_id: accounts.inter };
const plan = { description: 'Sofá', type: 'expense' };
const planRow = { ...plan, installments_count: 10, installment_amount_cents: 35000 };
const goal = { goal_id: row, cycle_id, name: 'Viagem' };

const prepaid = { card_id: row, name: 'Refeição' };

type Case = [AuditTable, Input['item'], Input['before'], Input['after'], string];
const insert: Case[] = [
  [
    'transactions',
    expense,
    null,
    { ...expense, amount_cents: 4890 },
    'lançou a despesa Feira | R$ 48,90',
  ],
  [
    'transactions',
    { ...expense, type: 'income' },
    null,
    { amount_cents: 100 },
    'lançou a receita Feira | R$ 1,00',
  ],
  [
    'account_statements',
    { account_id: accounts.inter, cycle_id },
    null,
    { due_date: '2026-12-10' },
    'criou a fatura de Inter em dez-26',
  ],
  [
    'settlements',
    { person_id, cycle_id },
    null,
    { amount_cents: 2000 },
    'registrou um pagamento de Laís em dez-26 | R$ 20,00',
  ],
  [
    'settlements',
    { person_id, cycle_id },
    null,
    { amount_cents: -2000 },
    'registrou um pagamento para Laís em dez-26 | R$ 20,00',
  ],
  [
    'balance_carryovers',
    moved,
    null,
    { amount_cents: 9000 },
    'passou o saldo de Laís de nov-26 para dez-26 | R$ 90,00',
  ],
  [
    'balance_carryovers',
    card,
    null,
    { amount_cents: 9000 },
    'passou o resto da fatura de Inter de nov-26 para dez-26 | R$ 90,00',
  ],
  [
    'person_cycle_agreements',
    { person_id, cycle_id },
    null,
    { amount_cents: 5000 },
    'definiu o valor combinado com Laís em dez-26 | R$ 50,00',
  ],
  ['installment_plans', plan, null, planRow, 'criou o parcelamento Sofá | 10x de R$ 350,00'],
  [
    'recurring_templates',
    plan,
    null,
    { amount_cents: 700 },
    'criou o item recorrente Sofá | R$ 7,00',
  ],
  [
    'cycles',
    { label: 'dez-26' },
    null,
    { label: 'dez-26', status: 'planned' },
    'criou o ciclo dez-26',
  ],
  [
    'budgets',
    { category_id: category, cycle_id: null },
    null,
    { amount_cents: 700 },
    'definiu o orçamento de Mercado | R$ 7,00',
  ],
  [
    'budgets',
    { category_id: category, cycle_id },
    null,
    { amount_cents: 700 },
    'definiu o orçamento de Mercado em dez-26 | R$ 7,00',
  ],
  [
    'budget_closures',
    { category_id: category, cycle_id },
    null,
    { cycle_id },
    'fechou o orçamento de Mercado em dez-26',
  ],
  [
    'goals',
    { name: 'Viagem' },
    null,
    { target_cents: 500000 },
    'criou a reserva Viagem | R$ 5.000,00',
  ],
  [
    'goal_cycle_plans',
    goal,
    null,
    { planned_cents: 700 },
    'planejou o aporte de Viagem em dez-26 | R$ 7,00',
  ],
  [
    'prepaid_cards',
    { name: 'Refeição' },
    null,
    { name: 'Refeição', topup_cents: 80000, topup_day: 1 },
    'criou o cartão pré-pago Refeição',
  ],
  [
    'prepaid_movements',
    { ...prepaid, kind: 'spend', description: 'Almoço' },
    null,
    { amount_cents: -700 },
    'lançou um gasto no pré-pago Refeição | R$ 7,00',
  ],
  [
    'prepaid_movements',
    { ...prepaid, kind: 'topup' },
    null,
    { amount_cents: 700 },
    'registrou uma recarga no pré-pago Refeição | R$ 7,00',
  ],
  [
    'prepaid_movements',
    { ...prepaid, kind: 'adjustment' },
    null,
    { amount_cents: -700 },
    'conferiu o saldo do pré-pago Refeição | -R$ 7,00',
  ],
  [
    'prepaid_movements',
    { ...prepaid, kind: 'adjustment' },
    null,
    { amount_cents: 0 },
    'conferiu o saldo do pré-pago Refeição',
  ],
  [
    'prepaid_card_shares',
    { ...prepaid, person_id },
    null,
    { show_movements: false },
    'passou a mostrar o pré-pago Refeição para Laís',
  ],
  ['goal_movements', goal, null, { amount_cents: 700 }, 'aportou na reserva Viagem | R$ 7,00'],
  ['goal_movements', goal, null, { amount_cents: -700 }, 'retirou da reserva Viagem | R$ 7,00'],
  [
    'goal_movements',
    goal,
    null,
    { kind: 'adjustment', amount_cents: 700 },
    'ajustou o saldo da reserva Viagem | +R$ 7,00',
  ],
  [
    'transaction_shares',
    { person_id, description: 'Feira' },
    null,
    { amount_cents: 700 },
    'mudou a divisão de Feira | Parte de Laís: vazio → R$ 7,00',
  ],
  [
    'installment_plan_shares',
    { person_id, description: 'Sofá' },
    null,
    { amount_cents: 700 },
    'mudou a divisão de Sofá | Parte de Laís: vazio → R$ 7,00',
  ],
  [
    'recurring_template_shares',
    { person_id, description: 'Luz' },
    null,
    { amount_cents: 700 },
    'mudou a divisão de Luz | Parte de Laís: vazio → R$ 7,00',
  ],
];
const on = '2026-12-20T10:00:00Z';
const update: Case[] = [
  [
    'transactions',
    expense,
    { amount_cents: 4890 },
    { amount_cents: 8490 },
    'mudou Feira | Valor: R$ 48,90 → R$ 84,90',
  ],
  [
    'transactions',
    expense,
    { category_id: other },
    { category_id: category },
    'mudou Feira | Categoria: Lazer → Mercado',
  ],
  ['transactions', expense, { settled_at: null }, { settled_at: on }, 'marcou Feira como pago'],
  [
    'transactions',
    { ...expense, type: 'income' },
    { settled_at: null },
    { settled_at: on },
    'marcou Feira como recebido',
  ],
  ['transactions', expense, { settled_at: on }, { settled_at: null }, 'voltou Feira para pendente'],
  ['transactions', expense, { deleted_at: null }, { deleted_at: on }, 'excluiu Feira'],
  ['transactions', expense, { deleted_at: on }, { deleted_at: null }, 'desfez a exclusão de Feira'],
  [
    'account_statements',
    { account_id: accounts.inter, cycle_id },
    { settled_at: null, settled_amount_cents: null },
    { settled_at: on, settled_amount_cents: 48000 },
    'pagou a fatura de Inter em dez-26 | R$ 480,00',
  ],
  [
    'account_statements',
    { account_id: accounts.inter, cycle_id },
    { settled_at: on, settled_amount_cents: 48000 },
    { settled_at: null, settled_amount_cents: null },
    'desfez o pagamento da fatura de Inter em dez-26 | R$ 480,00',
  ],
  [
    'account_statements',
    { account_id: accounts.inter, cycle_id },
    { due_date: '2026-12-10', custom_dates: false },
    { due_date: '2026-12-15', custom_dates: true },
    'mudou a fatura de Inter em dez-26 | Vencimento: 10/12/2026 → 15/12/2026',
  ],
  [
    'account_statements',
    { account_id: accounts.inter, cycle_id },
    { closed_on: null, closed_amount_cents: null },
    { closed_on: '2026-12-29', closed_amount_cents: 48000 },
    'fechou a fatura de Inter em dez-26 | R$ 480,00',
  ],
  [
    'account_statements',
    { account_id: accounts.inter, cycle_id },
    { closed_amount_cents: 48000 },
    { closed_amount_cents: 50000 },
    'corrigiu o fechamento da fatura de Inter em dez-26 | Valor da fatura: R$ 480,00 → R$ 500,00',
  ],
  [
    'account_statements',
    { account_id: accounts.inter, cycle_id },
    { closed_on: '2026-12-29', closed_amount_cents: 48000 },
    { closed_on: null, closed_amount_cents: null },
    'reabriu a fatura de Inter em dez-26 | R$ 480,00',
  ],
  [
    'settlements',
    { person_id, cycle_id },
    { notes: null },
    { notes: 'Pix' },
    'mudou um acerto com Laís em dez-26 | Observações: vazio → Pix',
  ],
  [
    'person_cycle_agreements',
    { person_id, cycle_id },
    { amount_cents: 1 },
    { amount_cents: 2 },
    'mudou o valor combinado com Laís em dez-26 | Valor: R$ 0,01 → R$ 0,02',
  ],
  [
    'balance_carryovers',
    moved,
    { amount_cents: 1 },
    { amount_cents: 2 },
    'mudou o saldo de Laís que passa de nov-26 para dez-26 | Valor: R$ 0,01 → R$ 0,02',
  ],
  [
    'balance_carryovers',
    card,
    { amount_cents: 1 },
    { amount_cents: 2 },
    'mudou o resto da fatura de Inter que passa de nov-26 para dez-26 | Valor: R$ 0,01 → R$ 0,02',
  ],
  [
    'installment_plans',
    plan,
    { installments_count: 10 },
    { installments_count: 12 },
    'mudou o parcelamento Sofá | Número de parcelas: 10 → 12',
  ],
  [
    'installment_plans',
    plan,
    { cancelled_at: null },
    { cancelled_at: on },
    'encerrou o parcelamento Sofá',
  ],
  [
    'installment_plans',
    plan,
    { cancelled_at: null, deleted_at: null },
    { cancelled_at: on, deleted_at: on },
    'excluiu o parcelamento Sofá',
  ],
  [
    'recurring_templates',
    plan,
    { day_of_month: 5 },
    { day_of_month: 8 },
    'mudou o item recorrente Sofá | Dia do mês: 5 → 8',
  ],
  [
    'recurring_templates',
    plan,
    { archived_at: null },
    { archived_at: on },
    'arquivou o item recorrente Sofá',
  ],
  [
    'recurring_templates',
    plan,
    { archived_at: on },
    { archived_at: null },
    'restaurou o item recorrente Sofá',
  ],
  [
    'cycles',
    { label: 'nov-26' },
    { status: 'open', closed_at: null },
    { status: 'closed', closed_at: on },
    'fechou nov-26',
  ],
  [
    'cycles',
    { label: 'nov-26' },
    { status: 'closed', closed_at: on },
    { status: 'planned', closed_at: null },
    'reabriu nov-26',
  ],
  [
    'cycles',
    { label: 'nov-26' },
    { status: 'planned' },
    { status: 'open' },
    'tornou nov-26 o ciclo atual',
  ],
  [
    'cycles',
    { label: 'nov-26' },
    { end_date: '2026-11-30' },
    { end_date: '2026-12-01' },
    'mudou o ciclo nov-26 | Fim: 30/11/2026 → 01/12/2026',
  ],
  [
    'cycles',
    { label: 'nov-26' },
    { bank_balance_cents: null },
    { bank_balance_cents: 100000 },
    'mudou o saldo no banco em nov-26 | Saldo no banco: vazio → R$ 1.000,00',
  ],
  [
    'budgets',
    { category_id: category, cycle_id: null },
    { amount_cents: 100 },
    { amount_cents: 200 },
    'mudou o orçamento de Mercado | Valor: R$ 1,00 → R$ 2,00',
  ],
  [
    'budgets',
    { category_id: category, cycle_id },
    { amount_cents: 100 },
    { amount_cents: 200 },
    'mudou o orçamento de Mercado em dez-26 | Valor: R$ 1,00 → R$ 2,00',
  ],
  [
    'goals',
    { name: 'Viagem' },
    { target_date: null },
    { target_date: '2027-06-01' },
    'mudou a reserva Viagem | Data desejada: vazio → 01/06/2027',
  ],
  [
    'goals',
    { name: 'Viagem' },
    { color: '#112233' },
    { color: '#445566' },
    'mudou a reserva Viagem | Cor: ',
  ],
  [
    'goals',
    { name: 'Viagem' },
    { archived_at: null },
    { archived_at: on },
    'arquivou a reserva Viagem',
  ],
  [
    'goals',
    { name: 'Viagem' },
    { archived_at: on },
    { archived_at: null },
    'restaurou a reserva Viagem',
  ],
  [
    'prepaid_cards',
    { name: 'Refeição' },
    { topup_cents: 80000 },
    { topup_cents: 90000 },
    'mudou o cartão pré-pago Refeição | Recarga mensal: R$ 800,00 → R$ 900,00',
  ],
  [
    'prepaid_cards',
    { name: 'Refeição' },
    { archived_at: null },
    { archived_at: on },
    'arquivou o cartão pré-pago Refeição',
  ],
  [
    'prepaid_movements',
    { ...prepaid, kind: 'spend', description: 'Almoço' },
    { amount_cents: -700 },
    { amount_cents: -800 },
    'mudou um gasto do pré-pago Refeição | Valor: -R$ 7,00 → -R$ 8,00',
  ],
  [
    'prepaid_card_shares',
    { ...prepaid, person_id },
    { show_movements: false },
    { show_movements: true },
    'passou a mostrar os lançamentos do pré-pago Refeição para Laís',
  ],
  [
    'goal_cycle_plans',
    goal,
    { planned_cents: 1 },
    { planned_cents: 2 },
    'mudou o aporte planejado de Viagem em dez-26 | Aporte planejado: R$ 0,01 → R$ 0,02',
  ],
  [
    'goal_movements',
    goal,
    { notes: 'a' },
    { notes: 'b' },
    'mudou um movimento da reserva Viagem | Observações: a → b',
  ],
  [
    'transaction_shares',
    { person_id, description: 'Feira' },
    { amount_cents: 100 },
    { amount_cents: 200 },
    'mudou a divisão de Feira | Parte de Laís: R$ 1,00 → R$ 2,00',
  ],
];
const remove: Case[] = [
  ['transactions', expense, { ...expense, amount_cents: 4890 }, null, 'excluiu Feira | R$ 48,90'],
  [
    'account_statements',
    { account_id: accounts.inter, cycle_id },
    { due_date: '2026-12-10' },
    null,
    'excluiu a fatura de Inter em dez-26',
  ],
  [
    'settlements',
    { person_id, cycle_id },
    { amount_cents: 2000 },
    null,
    'excluiu um pagamento de Laís em dez-26 | R$ 20,00',
  ],
  [
    'settlements',
    { person_id, cycle_id },
    { amount_cents: -2000 },
    null,
    'excluiu um pagamento para Laís em dez-26 | R$ 20,00',
  ],
  [
    'balance_carryovers',
    moved,
    { amount_cents: 9000 },
    null,
    'trouxe de volta para nov-26 o saldo de Laís que estava em dez-26 | R$ 90,00',
  ],
  [
    'balance_carryovers',
    card,
    { amount_cents: 9000 },
    null,
    'trouxe de volta para nov-26 o resto da fatura de Inter que estava em dez-26 | R$ 90,00',
  ],
  [
    'person_cycle_agreements',
    { person_id, cycle_id },
    { amount_cents: 5000 },
    null,
    'tirou o valor combinado com Laís em dez-26 | R$ 50,00',
  ],
  ['installment_plans', plan, planRow, null, 'excluiu o parcelamento Sofá | 10x de R$ 350,00'],
  [
    'recurring_templates',
    plan,
    { amount_cents: 700 },
    null,
    'excluiu o item recorrente Sofá | R$ 7,00',
  ],
  [
    'cycles',
    { label: 'dez-26' },
    { label: 'dez-26', status: 'planned' },
    null,
    'excluiu o ciclo dez-26',
  ],
  [
    'budgets',
    { category_id: category, cycle_id: null },
    { amount_cents: 700 },
    null,
    'tirou o orçamento de Mercado | R$ 7,00',
  ],
  [
    'budgets',
    { category_id: category, cycle_id },
    { amount_cents: 700 },
    null,
    'tirou o orçamento de Mercado em dez-26 | R$ 7,00',
  ],
  [
    'budget_closures',
    { category_id: category, cycle_id },
    { cycle_id },
    null,
    'reabriu o orçamento de Mercado em dez-26',
  ],
  [
    'budgets',
    { category_id: null, cycle_id: null },
    { amount_cents: 80000 },
    null,
    'tirou o orçamento de Gastos gerais | R$ 800,00',
  ],
  [
    'goals',
    { name: 'Viagem' },
    { target_cents: 500000 },
    null,
    'excluiu a reserva Viagem | R$ 5.000,00',
  ],
  [
    'goal_cycle_plans',
    goal,
    { planned_cents: 700 },
    null,
    'tirou o aporte planejado de Viagem em dez-26 | R$ 7,00',
  ],
  [
    'prepaid_cards',
    { name: 'Refeição' },
    { name: 'Refeição' },
    null,
    'excluiu o cartão pré-pago Refeição',
  ],
  [
    'prepaid_movements',
    { ...prepaid, kind: 'topup' },
    { amount_cents: 700 },
    null,
    'excluiu uma recarga do pré-pago Refeição | R$ 7,00',
  ],
  [
    'prepaid_card_shares',
    { ...prepaid, person_id },
    { show_movements: true },
    null,
    'deixou de mostrar o pré-pago Refeição para Laís',
  ],
  [
    'goal_movements',
    goal,
    { amount_cents: 700 },
    null,
    'excluiu um aporte da reserva Viagem | R$ 7,00',
  ],
  [
    'goal_movements',
    goal,
    { amount_cents: -700 },
    null,
    'excluiu uma retirada da reserva Viagem | R$ 7,00',
  ],
  [
    'goal_movements',
    goal,
    { kind: 'adjustment', amount_cents: -700 },
    null,
    'excluiu um ajuste da reserva Viagem | -R$ 7,00',
  ],
  [
    'transaction_shares',
    { person_id, description: 'Feira' },
    { amount_cents: 100 },
    null,
    'mudou a divisão de Feira | Parte de Laís: R$ 1,00 → vazio',
  ],
];

describe('describeChange: a frase de cada tipo (FE-130)', () => {
  it.each(insert)('cria: %s %#', (table, item, before, after, text) => {
    expect(line(run(change(table, 'INSERT', item, before, after)).lead)).toBe(text);
  });
  it.each(update)('muda: %s %#', (table, item, before, after, text) => {
    expect(line(run(change(table, 'UPDATE', item, before, after)).lead)).toBe(text);
  });
  it.each(remove)('exclui: %s %#', (table, item, before, after, text) => {
    expect(line(run(change(table, 'DELETE', item, before, after)).lead)).toBe(text);
  });

  it('todo tipo do filtro tem frase própria', () => {
    for (const table of Object.values(AUDIT_TYPES).flat()) {
      const { text } = run(change(table, 'INSERT', { name: 'X' }, null, {})).lead;
      expect(text, table).not.toMatch(/ainda não sabe mostrar/);
    }
  });

  it('vários campos: cada um com antes e depois; o pagamento é só mais um', () => {
    const { lead } = run(
      change(
        'transactions',
        'UPDATE',
        expense,
        { amount_cents: 100, due_date: null, settled_at: null, custom_amount: false },
        { amount_cents: 200, due_date: '2026-12-20', settled_at: on, custom_amount: true },
      ),
    );
    expect(line(lead)).toBe('mudou Feira');
    expect(fields(lead)).toEqual([
      'Valor: R$ 1,00 → R$ 2,00',
      'Vencimento: vazio → 20/12/2026',
      'Pago em: vazio → 20/12/2026',
    ]);
  });

  it('nenhum id nem nome de coluna aparece, mesmo sem os cadastros e com coluna nova', () => {
    const none = () => undefined;
    const names = { person: none, account: none, category: none, cycle: none, rule: none };
    for (const [table, item, before, after] of [...insert, ...update, ...remove]) {
      const action = before === null ? 'INSERT' : after === null ? 'DELETE' : 'UPDATE';
      const add = (r: Input['after']) =>
        r && { ...r, id: row, account_id: row, split_rule_id: row, brand_new_column: 'x' };
      const text = JSON.stringify(
        describeChange(auditEvent([change(table, action, item, add(before), add(after))]), {
          names,
        }),
      );
      expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}|_cents|_id\b|_at\b|brand_new/);
    }
  });

  it('tipo desconhecido mostra o texto genérico', () => {
    const { lead, summary } = run(
      change('constructor' as AuditTable, 'INSERT', {}, null, { secret_code: 'abc' }),
      change('novidade' as AuditTable, 'INSERT', {}, null, {}),
    );
    expect(line(lead)).toBe('mudou algo que esta versão do app ainda não sabe mostrar');
    expect(lead.fields).toEqual([]);
    expect(summary).toBe('1 outra alteração');
  });

  it('diz quem fez e por onde', () => {
    const by = (event: Partial<AuditEvent>) => {
      const { who, origin } = describeChange(
        auditEvent([change('goals', 'DELETE', { name: 'X' }, {})], event),
        context,
      );
      return `${who}, ${origin}`;
    };
    expect(by({})).toBe('Ana, pelo app');
    expect(by({ source: 'agent', agent: { id: row, name: 'Claude' } })).toBe(
      'Ana, pelo agente Claude',
    );
    expect(by({ source: 'agent', agent: { id: row, name: null } })).toBe(
      'Ana, por um agente de IA',
    );
    expect(by({ source: 'system', user: null })).toBe('O sistema, automático');
    expect(by({ user: { id: row, name: null } })).toBe('Uma conta excluída, pelo app');
  });
});

describe('describeChange: o que veio na mesma requisição (FE-130)', () => {
  const closed = change(
    'cycles',
    'UPDATE',
    { label: 'nov-26' },
    { status: 'open' },
    { status: 'closed' },
  );
  const carry = (id: string) =>
    change('balance_carryovers', 'INSERT', { ...moved, person_id: id }, null, {
      amount_cents: 100,
    });

  it('fechar o ciclo é a notícia; o que passou adiante é contado e fica nos detalhes', () => {
    const event = run(carry(people.partner), carry(people.mother), closed);
    expect(line(event.lead)).toBe('fechou nov-26');
    expect(event.summary).toBe('2 transferências');
    expect(event.others.map(line)).toEqual([
      'passou o saldo de Laís de nov-26 para dez-26 | R$ 1,00',
      'passou o saldo de Mãe de nov-26 para dez-26 | R$ 1,00',
    ]);
  });

  it('tornar um ciclo o atual vem antes do que fechou por isso', () => {
    const opened = change(
      'cycles',
      'UPDATE',
      { label: 'dez-26' },
      { status: 'planned' },
      { status: 'open' },
    );
    const event = run(closed, opened, carry(person_id));
    expect(line(event.lead)).toBe('tornou dez-26 o ciclo atual');
    expect(event.summary).toBe('1 ciclo e 1 transferência');
  });

  it('as parcelas de um parcelamento dizem o ciclo de cada uma', () => {
    const installment = (id: string, cycle: string) => ({
      ...change('transactions', 'INSERT', { ...expense, cycle_id: cycle }, null, {
        amount_cents: 100,
      }),
      row_id: id,
    });
    const event = run(
      installment(mockId('transaction', 1), cycles.closed),
      installment(mockId('transaction', 2), cycles.open),
      change('installment_plans', 'INSERT', plan, null, planRow),
    );
    expect(line(event.lead)).toBe('criou o parcelamento Sofá | 10x de R$ 350,00');
    expect(event.summary).toBe('2 lançamentos');
    expect(event.others.map((o) => o.text)).toEqual([
      'lançou a despesa Feira em nov-26',
      'lançou a despesa Feira em dez-26',
    ]);
  });

  it('as partes ficam com o lançamento delas, sem contar à parte', () => {
    const share = change(
      'transaction_shares',
      'INSERT',
      { person_id, description: 'Feira' },
      null,
      { amount_cents: 100 },
    );
    const created = run(
      share,
      change('transactions', 'INSERT', expense, null, { amount_cents: 200 }),
    );
    expect(line(created.lead)).toBe('lançou a despesa Feira | R$ 2,00');
    expect(fields(created.lead)).toEqual(['Parte de Laís: R$ 1,00']);
    expect(created.summary).toBeNull();

    const split = run(share, { ...share, item: { ...share.item, person_id: people.mother } });
    expect(line(split.lead)).toBe('mudou a divisão de Feira');
    expect(fields(split.lead)).toEqual([
      'Parte de Laís: vazio → R$ 1,00',
      'Parte de Mãe: vazio → R$ 1,00',
    ]);
    expect(split.others).toEqual([]);
  });

  it('apagar e criar de novo a mesma linha é uma mudança, ou nada', () => {
    const goals = change(
      'goals',
      'UPDATE',
      { name: 'Viagem' },
      { monthly_contribution_cents: 100 },
      { monthly_contribution_cents: 200 },
    );
    const planned = (action: 'INSERT' | 'DELETE', cycle: string, cents: number) => {
      const data = { planned_cents: cents };
      const item = { ...goal, cycle_id: cycle };
      return action === 'INSERT'
        ? change('goal_cycle_plans', action, item, null, data)
        : change('goal_cycle_plans', action, item, data);
    };
    const event = run(
      goals,
      planned('DELETE', cycles.open, 100),
      planned('DELETE', cycles.closed, 200),
      planned('INSERT', cycles.open, 200),
      planned('INSERT', cycles.closed, 200),
    );
    expect(line(event.lead)).toBe('mudou a reserva Viagem | Aporte mensal: R$ 1,00 → R$ 2,00');
    expect(event.others.map(line)).toEqual([
      'mudou o aporte planejado de Viagem em dez-26 | Aporte planejado: R$ 1,00 → R$ 2,00',
    ]);
  });

  it('o ciclo excluído empresta o nome às outras alterações', () => {
    const events = [auditEvent([change('cycles', 'DELETE', { label: 'jan-27' }, {})])];
    expect(cycleLabelsIn(events).get(row)).toBe('jan-27');
  });
});
