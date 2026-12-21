import { addMonths } from '@/lib/dates';
import { roundHalfAwayFromZero } from '@/lib/money';

/**
 * Contas do diálogo de compra parcelada (FE-061), as mesmas do backend (BE-081 e
 * `installment_status`). Servem só para mostrar o resumo antes de salvar: quem grava é o servidor.
 */

/** Parcela a partir do total: `round(total / n)`, meio para longe do zero. A sobra não é distribuída. */
export function installmentFromTotal(totalCents: number, count: number): number {
  return Number(roundHalfAwayFromZero({ num: BigInt(totalCents), den: BigInt(count) }));
}

/** Mês da 1ª parcela de uma compra antiga: "na 6ª em dez/26" → jul/26. */
export function firstMonthFrom(currentReferenceMonth: string, currentInstallment: number): string {
  return addMonths(currentReferenceMonth, -(currentInstallment - 1));
}

/** Mês da última parcela. */
export function lastMonthOf(firstReferenceMonth: string, count: number): string {
  return addMonths(firstReferenceMonth, count - 1);
}

export interface PlanSummaryData {
  /** Parcela em `referenceMonth`. */
  current: number;
  count: number;
  referenceMonth: string;
  lastMonth: string;
  /** Parcelas depois da atual. */
  remaining: number;
  /** `remaining × parcela`: a parcela do mês não entra (igual a `outstanding_cents`). */
  outstandingCents: number;
}

/** Resumo do plano visto de `referenceMonth`, na parcela `current`. */
export function planSummary(args: {
  installmentCents: number;
  count: number;
  firstMonth: string;
  current: number;
  referenceMonth: string;
}): PlanSummaryData {
  const remaining = Math.max(0, args.count - args.current);
  return {
    current: args.current,
    count: args.count,
    referenceMonth: args.referenceMonth,
    lastMonth: lastMonthOf(args.firstMonth, args.count),
    remaining,
    outstandingCents: remaining * args.installmentCents,
  };
}
