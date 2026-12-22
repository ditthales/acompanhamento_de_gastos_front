import type { PersonBalances, Settlement } from '@/features/settlements/types';
import { db, inWorkspace } from './db';

/**
 * A view `person_cycle_balances` do backend sobre o banco dos mocks: por pessoa e ciclo, o devido
 * (partes do que eu paguei), a minha parte no que ela pagou, o acertado, o que veio de outro ciclo ou
 * passou para ele (BE-112) e o saldo. Só entra par com algum desses valores. A lista de pessoas
 * (BE-023), o checklist (BE-059) e o extrato (BE-103) saem daqui, então batem entre si.
 */
export type PersonCycleAmounts = Omit<
  PersonBalances['cycles'][number],
  'cycle_id' | 'label' | 'reference_month' | 'status'
>;
export interface PersonCycleBalance extends PersonCycleAmounts {
  person_id: string;
  cycle_id: string;
}

/**
 * Só os valores de uma linha; sem linha, tudo 0. O combinado (FE-083) ainda não existe nos mocks e
 * vem vazio.
 */
export function personCycleAmounts(row?: PersonCycleBalance): PersonCycleAmounts {
  const balance = row?.balance_cents ?? 0;
  return {
    owed_cents: row?.owed_cents ?? 0,
    i_owe_cents: row?.i_owe_cents ?? 0,
    settled_cents: row?.settled_cents ?? 0,
    carried_in_cents: row?.carried_in_cents ?? 0,
    carried_out_cents: row?.carried_out_cents ?? 0,
    balance_cents: balance,
    agreed_cents: null,
    forecast_in_cents: 0,
    pending_cents: balance,
  };
}

export function personCycleBalances(
  ws: string,
  filter: { personId?: string; cycleId?: string } = {},
): PersonCycleBalance[] {
  const rows = new Map<string, PersonCycleBalance>();
  type Part =
    'owed_cents' | 'settled_cents' | 'i_owe_cents' | 'carried_in_cents' | 'carried_out_cents';
  const add = (person_id: string, cycle_id: string, part: Part, cents: number) => {
    if (filter.personId && filter.personId !== person_id) return;
    if (filter.cycleId && filter.cycleId !== cycle_id) return;
    const key = `${person_id}/${cycle_id}`;
    const row = rows.get(key) ?? {
      person_id,
      cycle_id,
      ...personCycleAmounts(),
    };
    row[part] += cents;
    row.balance_cents =
      row.owed_cents -
      row.i_owe_cents -
      row.settled_cents +
      row.carried_in_cents -
      row.carried_out_cents;
    row.pending_cents = row.balance_cents;
    rows.set(key, row);
  };
  for (const t of inWorkspace(db.transactions, ws)) {
    if (t.paid_by_person_id) {
      add(t.paid_by_person_id, t.cycle_id, 'i_owe_cents', t.my_amount_cents);
      continue;
    }
    for (const share of t.shares)
      add(share.person_id, t.cycle_id, 'owed_cents', share.amount_cents);
  }
  for (const s of inWorkspace(db.settlements, ws)) {
    add(s.person_id, s.cycle_id, 'settled_cents', s.amount_cents);
  }
  for (const k of db.carryovers) {
    if (k.workspace_id !== ws || k.person_id === null) continue;
    add(k.person_id, k.to_cycle_id, 'carried_in_cents', k.amount_cents);
    add(k.person_id, k.from_cycle_id, 'carried_out_cents', k.amount_cents);
  }
  return [...rows.values()];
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
