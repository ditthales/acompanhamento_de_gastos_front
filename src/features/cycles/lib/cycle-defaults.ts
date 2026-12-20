import { addDays, addMonths, defaultLabel } from '@/lib/dates';
import type { Cycle } from '../types';

/**
 * Padrões do "Novo ciclo" (FE-031), os mesmos do backend (BE-052), calculados aqui para o diálogo
 * mostrar e enviar valores explícitos (o ciclo criado é o que o usuário viu):
 * - mês de referência: o seguinte ao do ciclo de maior `reference_month` (não o atual);
 * - início: o dia seguinte ao fim do ciclo anterior ao mês; sem anterior, o dia 1 do mês;
 * - fim: início + 1 mês − 1 dia (o dia limitado ao fim do mês, como `addMonths`);
 * - rótulo: `defaultLabel(início, fim)`.
 */

type CycleLike = Pick<Cycle, 'reference_month' | 'end_date'>;

/** `2027-01-05` → `2027-02-04`; `2027-01-31` → `2027-02-27` (28/02 − 1 dia, como o backend). */
export const defaultEnd = (start: string) => addDays(addMonths(start, 1), -1);

/** Mês de referência padrão: o seguinte ao último ciclo, ou o mês de `today` sem ciclos. */
export function defaultReferenceMonth(cycles: CycleLike[], today: string): string {
  const latest = newest(cycles);
  return latest ? addMonths(latest.reference_month, 1) : `${today.slice(0, 7)}-01`;
}

/** Início, fim e rótulo padrão para um mês de referência (`YYYY-MM-01`). */
export function defaultDates(cycles: CycleLike[], referenceMonth: string) {
  const previous = newest(cycles.filter((c) => c.reference_month < referenceMonth));
  const start = previous ? addDays(previous.end_date, 1) : referenceMonth;
  const end = defaultEnd(start);
  return { start_date: start, end_date: end, label: defaultLabel(start, end) };
}

function newest<T extends CycleLike>(cycles: T[]): T | undefined {
  return cycles.reduce<T | undefined>(
    (best, c) => (!best || c.reference_month > best.reference_month ? c : best),
    undefined,
  );
}
