import {
  addDays,
  addMonths,
  daysInMonth,
  defaultLabel,
  monthsBetween,
  onDay,
  parseIsoDate,
} from '@/lib/dates';
import type { Cycle } from '../types';

/**
 * Padrões do "Novo ciclo" (FE-031), calculados aqui para o diálogo mostrar e enviar valores
 * explícitos (o ciclo criado é o que o usuário viu). O ciclo vai do dia do salário à véspera do
 * seguinte (D-016 do backend):
 * - mês de referência: o seguinte ao do ciclo de maior `reference_month` (não o atual);
 * - início: o dia seguinte ao fim do ciclo anterior; se o mês escolhido pula meses, o mesmo dia do
 *   salário, tantos meses depois quantos foram pulados; sem anterior, o dia 1 do mês;
 * - fim: a véspera do mesmo dia no mês seguinte;
 * - rótulo: `defaultLabel(início, fim)`.
 */

type CycleLike = Pick<Cycle, 'reference_month' | 'start_date' | 'end_date'>;

const dayOf = (iso: string) => parseIsoDate(iso).day;

/** O dia `payday` no mês que vem `months` depois do de `iso`, limitado ao fim dele. */
const paydayAfter = (iso: string, months: number, payday: number) =>
  onDay(addMonths(onDay(iso, 1), months), payday);

/**
 * A véspera do salário seguinte: `2027-01-05` → `2027-02-04`; `2027-01-31` → `2027-02-27`. `payday`
 * é o dia certo quando o início foi encurtado pelo mês: `defaultEnd('2027-02-28', 30)` → 29/03.
 */
export const defaultEnd = (start: string, payday: number = dayOf(start)) =>
  addDays(paydayAfter(start, 1, payday), -1);

/** Mês de referência padrão: o seguinte ao último ciclo, ou o mês de `today` sem ciclos. */
export function defaultReferenceMonth(
  cycles: Pick<Cycle, 'reference_month'>[],
  today: string,
): string {
  const latest = newest(cycles);
  return latest ? addMonths(latest.reference_month, 1) : `${today.slice(0, 7)}-01`;
}

/** Início, fim e rótulo padrão para um mês de referência (`YYYY-MM-01`). */
export function defaultDates(cycles: CycleLike[], referenceMonth: string) {
  const previous = newest(cycles.filter((c) => c.reference_month < referenceMonth));
  let start = referenceMonth;
  let payday = 1;
  if (previous) {
    start = addDays(previous.end_date, 1);
    payday = paydayOf(start, previous.start_date);
    const skipped = monthsBetween(previous.reference_month, referenceMonth) - 1;
    if (skipped > 0) start = paydayAfter(start, skipped, payday);
  }
  const end = defaultEnd(start, payday);
  return { start_date: start, end_date: end, label: defaultLabel(start, end) };
}

/**
 * O dia do salário de um ciclo que começa em `start`. No último dia do mês ele pode ter sido
 * encurtado (dia 30 em fevereiro vira 28): aí vale o do ciclo anterior, se for maior.
 */
function paydayOf(start: string, previousStart: string): number {
  const { year, month, day } = parseIsoDate(start);
  return day === daysInMonth(year, month) ? Math.max(day, dayOf(previousStart)) : day;
}

function newest<T extends Pick<Cycle, 'reference_month'>>(cycles: T[]): T | undefined {
  return cycles.reduce<T | undefined>(
    (best, c) => (!best || c.reference_month > best.reference_month ? c : best),
    undefined,
  );
}
