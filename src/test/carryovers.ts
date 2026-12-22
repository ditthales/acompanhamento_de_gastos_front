import type { ClosedCycle, Cycle } from '@/features/cycles/types';
import { db, inWorkspace } from './db';
import { checklistItems } from './handlers/cycle-views';
import { createStatements } from './handlers/registers';

/**
 * A passagem do saldo das pessoas e do resto das faturas entre ciclos (BE-113, BE-117), sobre o
 * banco dos mocks. Fechar, abrir, criar e reabrir usam estas funções, como no backend.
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
  return checklistItems(ws, cycleId)
    .flatMap((i): Carryover[] => {
      const common = { label: i.label, to_cycle };
      if (i.item_kind === 'statement' && i.status === 'partial') {
        return [
          { kind: 'statement', account_id: i.account_id, amount_cents: i.pending_cents, ...common },
        ];
      }
      if ((i.item_kind === 'receivable' || i.item_kind === 'payable') && i.amount_cents !== 0) {
        const amount_cents = i.item_kind === 'payable' ? -i.amount_cents : i.amount_cents;
        return [{ kind: 'person', person_id: i.item_id, amount_cents, ...common }];
      }
      return [];
    })
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.label.localeCompare(b.label, 'pt-BR'));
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

/** Fecha o ciclo e passa os saldos para o seguinte, se houver. */
export function closeAndCarry(ws: string, cycle: Cycle, closedAt: string): void {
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
