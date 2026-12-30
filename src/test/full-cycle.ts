import { db } from './db';
import {
  makeAccount,
  makeCategory,
  makePerson,
  makePlan,
  makeStatement,
  makeTransaction,
  mockId,
} from './factories';
import { SEED, SEED_WS, seedBudgets, seedCarriedDebt, seedGoals } from './seed';

/**
 * O ciclo atual do `seed` com um caso de cada coisa que o PDF do ciclo mostra (FE-177): estorno, compra
 * paga por outra pessoa, divisão entre três, parcela, recorrente ajustado, fatura fechada com diferença e
 * paga em parte, combinado, observações, saldo no banco e conta, categoria e pessoa arquivadas.
 */
export function seedFullCycle(): void {
  seedCarriedDebt(db);
  seedBudgets(db);
  seedGoals(db);
  const { accounts, cycles, people } = SEED;
  const scoped = <T extends object>(row: T) => ({ ...row, workspace_id: SEED_WS });
  const archived_at = '2026-12-20T12:00:00Z';
  const wallet = mockId('account', 60);
  const gifts = mockId('category', 60);
  const aunt = mockId('person', 60);

  Object.assign(
    db.cycles.find((c) => c.id === cycles.open)!,
    { notes: 'Mês da ceia em casa.' },
  );
  db.accounts.push(
    scoped(
      makeAccount({
        id: wallet,
        name: 'Carteira antiga',
        kind: 'cash',
        sort_order: 9,
        archived_at,
      }),
    ),
  );
  db.categories.push(
    scoped(makeCategory({ id: gifts, name: 'Presentes', code: null, archived_at })),
  );
  db.people.push(scoped(makePerson({ id: aunt, name: 'Tia Lúcia', archived_at })));
  db.bankBalances.push({ cycle_id: cycles.open, balance_cents: 200000, settled_cents: 0 });
  db.agreements.push({
    workspace_id: SEED_WS,
    cycle_id: cycles.open,
    person_id: mockId('person', 6),
    amount_cents: 60000,
  });

  let n = 600;
  const tx = (fields: Parameters<typeof makeTransaction>[0]) => {
    n += 1;
    db.transactions.push(scoped(makeTransaction({ id: mockId('transaction', n), ...fields })));
  };
  tx({ description: 'Estorno da passagem', amount_cents: -5000, occurred_on: '2026-12-15' });
  tx({
    description: 'Farmácia',
    account_id: null,
    paid_by_person_id: people.friend,
    amount_cents: 8000,
    my_amount_cents: 4000,
    shares: [{ person_id: people.friend, person_name: 'Bruno', amount_cents: 4000 }],
    occurred_on: '2026-12-16',
    is_settled: true,
  });
  tx({
    description: 'Ceia',
    amount_cents: 30000,
    my_amount_cents: 10000,
    shares: [
      { person_id: people.mother, person_name: 'Mãe', amount_cents: 10000 },
      { person_id: people.partner, person_name: 'Parceira', amount_cents: 10000 },
    ],
    occurred_on: '2026-12-24',
    notes: 'Peru, farofa e sobremesa 🎄',
  });
  tx({
    description: 'Notebook',
    amount_cents: 28063,
    occurred_on: '2026-12-05',
    installment_plan_id: mockId('plan', 1),
    installment_number: 6,
    installments_count: 12,
  });
  tx({
    description: 'Internet',
    account_id: accounts.checking,
    category_id: mockId('category', 2),
    amount_cents: 12990,
    occurred_on: '2026-12-05',
    due_date: '2026-12-22',
    custom_dates: true,
    custom_amount: true,
    recurring_template_id: mockId('recurring', 2),
    settled_at: '2026-12-22T14:00:00Z',
    is_settled: true,
  });
  tx({
    description: 'Presente da vizinha',
    account_id: wallet,
    category_id: gifts,
    amount_cents: 7000,
    occurred_on: '2026-12-18',
    settled_at: '2026-12-18T14:00:00Z',
    is_settled: true,
  });
  tx({
    type: 'income',
    description: 'Cashback',
    category_id: null,
    amount_cents: 1500,
    occurred_on: '2026-12-19',
  });
  tx({
    type: 'income',
    description: 'Bolo por encomenda',
    account_id: accounts.checking,
    category_id: null,
    counterparty_person_id: aunt,
    amount_cents: 9000,
    occurred_on: '2026-12-19',
    due_date: '2026-12-28',
  });

  Object.assign(
    db.statements.find((s) => s.id === mockId('statement', 1))!,
    {
      custom_dates: true,
      closed_on: '2026-12-28',
      closed_amount_cents: 82413,
      settled_at: '2026-12-29T13:00:00Z',
      settled_amount_cents: 50000,
    },
  );
  db.carryovers.push({
    workspace_id: SEED_WS,
    from_cycle_id: cycles.closed,
    to_cycle_id: cycles.open,
    person_id: null,
    account_id: accounts.nubank,
    amount_cents: 15000,
  });
  db.statements.push({
    ...scoped(
      makeStatement({
        id: mockId('statement', 3),
        account_id: accounts.nubank,
        account_name: 'Nubank',
        closing_date: '2026-12-05',
        due_date: '2026-12-12',
        settled_at: '2026-12-12T13:00:00Z',
        settled_amount_cents: 262175,
      }),
    ),
    cycle_id: cycles.closed,
  });
  db.plans.push(
    scoped(
      makePlan({
        id: mockId('plan', 60),
        type: 'income',
        description: 'Empréstimo à Tia Lúcia',
        account_id: null,
        account_name: null,
        counterparty_person_id: aunt,
        due_day: 28,
        category_id: null,
        installment_amount_cents: 10000,
        installments_count: 10,
        first_reference_month: '2026-10-01',
        last_reference_month: '2027-07-01',
        total_amount_cents: null,
        purchase_date: null,
      }),
    ),
  );
  db.goalMovements.push(
    scoped({
      id: mockId('goalMovement', 60),
      goal_id: mockId('goal', 1),
      kind: 'adjustment' as const,
      cycle_id: null,
      amount_cents: 732,
      occurred_on: '2026-12-28',
      notes: 'Rendimento',
      created_at: '2026-12-28T12:00:00Z',
    }),
  );
  db.goals.find((g) => g.id === mockId('goal', 2))!.target_date = '2027-07-01';
}
