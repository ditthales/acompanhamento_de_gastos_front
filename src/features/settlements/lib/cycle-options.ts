import type { Cycle } from '@/features/cycles/types';
import type { PersonBalances } from '../types';

/** Um ciclo no seletor do acerto (FE-071), com o saldo da pessoa nele. */
export interface SettlementCycle {
  id: string;
  label: string;
  reference_month: string;
  balance_cents: number;
  /** Fechado: aparece desabilitado, porque a API recusa (`409 CYCLE_CLOSED`). */
  closed: boolean;
}

/**
 * Ciclos a que um acerto pode se referir: os que têm saldo da pessoa (BE-103, para quitar um mês
 * antigo) e os `open`/`planned` sem saldo (BE-050, para adiantamentos). Mais novo primeiro. O
 * status da lista de ciclos vale sobre o do extrato, que pode ter sido lido antes.
 */
export function settlementCycles(
  balances: PersonBalances['cycles'],
  cycles: Pick<Cycle, 'id' | 'label' | 'reference_month' | 'status'>[],
): SettlementCycle[] {
  const known = new Map(cycles.map((c) => [c.id, c]));
  const withBalance = balances.map((b) => ({
    id: b.cycle_id,
    label: b.label,
    reference_month: b.reference_month,
    balance_cents: b.balance_cents,
    closed: (known.get(b.cycle_id)?.status ?? b.status) === 'closed',
  }));
  const listed = new Set(withBalance.map((c) => c.id));
  const withoutBalance = cycles
    .filter((c) => c.status !== 'closed' && !listed.has(c.id))
    .map((c) => ({
      id: c.id,
      label: c.label,
      reference_month: c.reference_month,
      balance_cents: 0,
      closed: false,
    }));
  return [...withBalance, ...withoutBalance].sort((a, b) =>
    b.reference_month.localeCompare(a.reference_month),
  );
}
