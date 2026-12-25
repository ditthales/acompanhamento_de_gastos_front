import type { ClosedCycle, Cycle } from '@/features/cycles/types';
import { db, inWorkspace } from './db';
import { freezeBudgets } from './handlers/budgets';
import { cycleStatements } from './handlers/cycle-views';
import { createStatements } from './handlers/registers';
import { personCycleBalances, personName } from './person-balances';

/**
 * A passagem do saldo das pessoas e do resto das faturas entre ciclos (BE-113, BE-117), sobre o
 * banco dos mocks. Fechar, abrir, criar, reabrir e excluir usam estas funções, como no backend.
 */

type Carryover = ClosedCycle['carryovers'][number];

/** Destino: o primeiro ciclo não fechado depois do que fecha. */
export function carryTarget(ws: string, from: Cycle): Carryover['to_cycle'] {
  const next = inWorkspace(db.cycles, ws)
    .filter((c) => c.status !== 'closed' && c.reference_month > from.reference_month)
    .sort((a, b) => a.reference_month.localeCompare(b.reference_month))[0];
  return next ? { id: next.id, label: next.label } : null;
}

/** O que passa do ciclo: pessoas com saldo e, depois, faturas pagas em parte, por nome. */
export function pendingCarryovers(
  ws: string,
  cycleId: string,
  to_cycle: Carryover['to_cycle'],
): Carryover[] {
  // O saldo real: o combinado e o previsto não mudam o que passa (BE-114).
  const people = personCycleBalances(ws, { cycleId })
    .filter((b) => b.balance_cents !== 0)
    .map((b): Carryover => ({
      kind: 'person',
      person_id: b.person_id,
      label: personName(ws, b.person_id),
      amount_cents: b.balance_cents,
      to_cycle,
    }));
  const statements = cycleStatements(ws, cycleId)
    .filter((s) => s.status === 'partial')
    .map((s): Carryover => ({
      kind: 'statement',
      account_id: s.account_id,
      label: s.account_name,
      amount_cents: s.pending_cents,
      to_cycle,
    }));
  const byLabel = (a: Carryover, b: Carryover) => a.label.localeCompare(b.label, 'pt-BR');
  return [...people.sort(byLabel), ...statements.sort(byLabel)];
}

/** Grava a passagem. O cartão sem fatura no destino ganha uma. */
export function carryOut(ws: string, fromId: string, toId: string): void {
  for (const item of pendingCarryovers(ws, fromId, null)) {
    if (item.kind === 'statement') {
      const account = inWorkspace(db.accounts, ws).find((a) => a.id === item.account_id);
      if (account) createStatements(ws, account);
    }
    db.carryovers.push({
      workspace_id: ws,
      from_cycle_id: fromId,
      to_cycle_id: toId,
      person_id: item.kind === 'person' ? item.person_id : null,
      account_id: item.kind === 'statement' ? item.account_id : null,
      amount_cents: item.amount_cents,
    });
  }
}

/** Fecha o ciclo, guarda nele os limites que valiam (BE-121) e passa os saldos para o seguinte. */
export function closeAndCarry(ws: string, cycle: Cycle, closedAt: string): void {
  freezeBudgets(ws, cycle.id);
  const to = carryTarget(ws, cycle);
  if (to) carryOut(ws, cycle.id, to.id);
  cycle.status = 'closed';
  cycle.closed_at = closedAt;
}

/**
 * Ciclo novo: recebe o que restou nos fechados anteriores. Devolve quantos saldos vieram. Com um
 * fechado depois dele, não faz nada: está completando o histórico.
 */
export function carryIntoNew(ws: string, to: Cycle): number {
  const closed = inWorkspace(db.cycles, ws).filter((c) => c.status === 'closed');
  if (!closed.some((c) => c.reference_month > to.reference_month)) {
    for (const from of closed) carryOut(ws, from.id, to.id);
  }
  return db.carryovers.filter((k) => k.workspace_id === ws && k.to_cycle_id === to.id).length;
}

/** Reabrir desfaz a passagem. Se foi para um ciclo já fechado, devolve o id dele e nada muda. */
export function undoCarryOut(ws: string, cycleId: string): string | null {
  const out = db.carryovers.filter((k) => k.workspace_id === ws && k.from_cycle_id === cycleId);
  const blocked = out.find(
    (k) => db.cycles.find((c) => c.id === k.to_cycle_id)?.status === 'closed',
  );
  if (blocked) return blocked.to_cycle_id;
  db.carryovers = db.carryovers.filter((k) => !out.includes(k));
  return null;
}

/** Excluir o destino (BE-179): o que ele recebeu passa para o próximo não fechado ou volta. */
export function redirectCarriedInto(ws: string, deletedId: string): void {
  const into = db.carryovers.filter((k) => k.workspace_id === ws && k.to_cycle_id === deletedId);
  db.carryovers = db.carryovers.filter((k) => !into.includes(k));
  db.cycles = db.cycles.filter((c) => c.id !== deletedId);
  for (const fromId of new Set(into.map((k) => k.from_cycle_id))) {
    const to = carryTarget(
      ws,
      db.cycles.find((c) => c.id === fromId)!,
    );
    if (to) carryOut(ws, fromId, to.id);
  }
}
