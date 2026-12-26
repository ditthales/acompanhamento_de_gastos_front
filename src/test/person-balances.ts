import type { PersonBalances, Settlement } from '@/features/settlements/types';
import type { Transaction } from '@/features/transactions/types';
import { db, inWorkspace } from './db';

/**
 * A view `person_cycle_balances` do backend sobre o banco dos mocks: por pessoa e ciclo, o devido
 * (partes do que eu paguei), a minha parte no que ela pagou, o acertado, o que veio de outro ciclo ou
 * passou para ele (BE-112) e o saldo. Só entra par com algum desses valores. A lista de pessoas
 * (BE-023), o checklist (BE-059) e o extrato (BE-103) saem daqui, então batem entre si. Como em
 * `person_cycle_expected`, cada linha leva o combinado e o previsto do ciclo anterior (BE-114).
 */
export type PersonCycleAmounts = Omit<
  PersonBalances['cycles'][number],
  'cycle_id' | 'label' | 'reference_month' | 'status'
>;
export interface PersonCycleBalance extends PersonCycleAmounts {
  person_id: string;
  cycle_id: string;
}

/** Receita ou despesa direto com uma pessoa: a view `person_entries` do backend (BE-168). */
export function isPersonEntry(ws: string, t: Transaction): boolean {
  const { counterparty_person_id: id, account_id, paid_by_person_id } = t;
  if (!id || paid_by_person_id) return false;
  if (inWorkspace(db.people, ws).some((p) => p.id === id && p.is_self)) return false;
  return !inWorkspace(db.accounts, ws).some((a) => a.id === account_id && a.kind === 'credit_card');
}

/** Entrou na conta da pessoa, e a conta está zerada no ciclo (BE-168). */
export function settledByPerson(ws: string, t: Transaction): boolean {
  if (t.settled_at !== null || !isPersonEntry(ws, t)) return false;
  const [row] = personCycleBalances(ws, {
    personId: t.counterparty_person_id!,
    cycleId: t.cycle_id,
  });
  return row?.balance_cents === 0 && row.carried_out_cents === 0;
}

/** Só os valores de uma linha; sem linha, tudo 0. */
export function personCycleAmounts(row?: PersonCycleBalance): PersonCycleAmounts {
  return {
    owed_cents: row?.owed_cents ?? 0,
    i_owe_cents: row?.i_owe_cents ?? 0,
    settled_cents: row?.settled_cents ?? 0,
    received_cents: row?.received_cents ?? 0,
    paid_cents: row?.paid_cents ?? 0,
    carried_in_cents: row?.carried_in_cents ?? 0,
    carried_out_cents: row?.carried_out_cents ?? 0,
    balance_cents: row?.balance_cents ?? 0,
    agreed_cents: row?.agreed_cents ?? null,
    forecast_in_cents: row?.forecast_in_cents ?? 0,
    deferred_cents: row?.deferred_cents ?? 0,
    pending_cents: row?.pending_cents ?? 0,
  };
}

export function personCycleBalances(
  ws: string,
  filter: { personId?: string; cycleId?: string } = {},
): PersonCycleBalance[] {
  const rows = new Map<string, PersonCycleBalance>();
  type Part =
    'owed_cents' | 'settled_cents' | 'i_owe_cents' | 'carried_in_cents' | 'carried_out_cents';
  const rowOf = (person_id: string, cycle_id: string) => {
    const key = `${person_id}/${cycle_id}`;
    const row = rows.get(key) ?? { person_id, cycle_id, ...personCycleAmounts() };
    rows.set(key, row);
    return row;
  };
  const add = (person_id: string, cycle_id: string, part: Part, cents: number) => {
    const row = rowOf(person_id, cycle_id);
    row[part] += cents;
    row.balance_cents =
      row.owed_cents -
      row.i_owe_cents -
      row.settled_cents +
      row.carried_in_cents -
      row.carried_out_cents;
  };
  const settle = (person_id: string, cycle_id: string, cents: number) => {
    const row = rowOf(person_id, cycle_id);
    if (cents > 0) row.received_cents += cents;
    else row.paid_cents -= cents;
    add(person_id, cycle_id, 'settled_cents', cents);
  };
  for (const t of inWorkspace(db.transactions, ws)) {
    if (t.paid_by_person_id) {
      add(t.paid_by_person_id, t.cycle_id, 'i_owe_cents', t.my_amount_cents);
      continue;
    }
    for (const share of t.shares)
      add(share.person_id, t.cycle_id, 'owed_cents', share.amount_cents);
    if (isPersonEntry(ws, t)) {
      const income = t.type === 'income';
      add(
        t.counterparty_person_id!,
        t.cycle_id,
        income ? 'owed_cents' : 'i_owe_cents',
        t.amount_cents,
      );
      if (t.settled_at) {
        settle(t.counterparty_person_id!, t.cycle_id, income ? t.amount_cents : -t.amount_cents);
      }
    }
  }
  for (const s of inWorkspace(db.settlements, ws)) {
    settle(s.person_id, s.cycle_id, s.amount_cents);
  }
  for (const k of db.carryovers) {
    if (k.workspace_id !== ws || k.person_id === null) continue;
    add(k.person_id, k.to_cycle_id, 'carried_in_cents', k.amount_cents);
    add(k.person_id, k.from_cycle_id, 'carried_out_cents', k.amount_cents);
  }

  // O que passa do combinado é previsto no próximo ciclo não fechado, e segue adiante (BE-184). Na
  // ordem dos ciclos, porque o previsto de um depende do anterior.
  const openCycles = inWorkspace(db.cycles, ws)
    .filter((c) => c.status !== 'closed')
    .sort((a, b) => a.reference_month.localeCompare(b.reference_month));
  const agreements = db.agreements.filter((a) => a.workspace_id === ws);
  openCycles.forEach((cycle, index) => {
    const to = openCycles[index + 1]?.id;
    if (!to) return;
    for (const a of agreements.filter((x) => x.cycle_id === cycle.id)) {
      const row = rows.get(`${a.person_id}/${a.cycle_id}`);
      const cents = row ? deferredCents(row, a.amount_cents) : 0;
      if (cents > 0) rowOf(a.person_id, to).forecast_in_cents = cents;
    }
  });
  for (const row of rows.values()) {
    const agreed = agreements.find(
      (a) => a.person_id === row.person_id && a.cycle_id === row.cycle_id,
    );
    const expected = row.balance_cents + row.forecast_in_cents;
    row.agreed_cents = agreed?.amount_cents ?? null;
    row.deferred_cents =
      agreed && openCycles.some((c) => c.id === row.cycle_id)
        ? deferredCents(row, agreed.amount_cents)
        : 0;
    row.pending_cents =
      agreed && expected > 0
        ? Math.min(expected, Math.max(agreed.amount_cents - row.received_cents, 0))
        : expected;
  }
  return [...rows.values()].filter(
    (r) =>
      (!filter.personId || r.person_id === filter.personId) &&
      (!filter.cycleId || r.cycle_id === filter.cycleId),
  );
}

/** Quanto passa do combinado, contando o previsto que veio de antes (BE-114, BE-184). */
export function deferredCents(
  row: Pick<PersonCycleBalance, 'balance_cents' | 'forecast_in_cents' | 'received_cents'>,
  agreed: number,
): number {
  const expected = row.balance_cents + row.forecast_in_cents;
  return Math.max(expected - Math.max(agreed - row.received_cents, 0), 0);
}

/** Saldo total da pessoa. `balance_cents` gravado na pessoa vale no lugar da conta (testes). */
export function personTotal(ws: string, personId: string): number {
  const fixed = db.people.find((p) => p.workspace_id === ws && p.id === personId)?.balance_cents;
  if (fixed !== undefined) return fixed;
  return personCycleBalances(ws, { personId }).reduce((sum, b) => sum + b.balance_cents, 0);
}

export const personName = (ws: string, personId: string) =>
  inWorkspace(db.people, ws).find((p) => p.id === personId)?.name ?? '';

/** Mais recente primeiro (`settled_on`, `created_at`), como o BE-100. */
export const newestSettlement = (a: Settlement, b: Settlement) =>
  b.settled_on.localeCompare(a.settled_on) || b.created_at.localeCompare(a.created_at);
