import { defaultEnd } from '@/features/cycles/lib/cycle-defaults';
import { addDays, addMonths, clampDay, daysInMonth, parseIsoDate, toIsoDate } from '@/lib/dates';

/** Mês cheio: do dia 1 ao último dia. `referenceMonth` é `YYYY-MM-01`. */
export const fullMonth = (referenceMonth: string) => ({
  start_date: referenceMonth,
  end_date: defaultEnd(referenceMonth),
});

/** O dia do fechamento no mês (31 vira o último dia dos meses curtos). */
function closingIn(referenceMonth: string, closingDay: number): string {
  const { year, month } = parseIsoDate(referenceMonth);
  return toIsoDate({ year, month, day: clampDay(year, month, closingDay) });
}

/**
 * Período alinhado ao cartão: começa no dia seguinte ao fechamento do mês de referência e vai até
 * o fechamento seguinte (fecha dia 4, dezembro → 05/12 a 04/01). Quem fecha no último dia do mês
 * começaria já no mês seguinte: aí o alinhamento é o próprio mês cheio.
 */
export function alignedToClosing(referenceMonth: string, closingDay: number) {
  const { year, month } = parseIsoDate(referenceMonth);
  if (closingDay >= daysInMonth(year, month)) return fullMonth(referenceMonth);
  return {
    start_date: addDays(closingIn(referenceMonth, closingDay), 1),
    end_date: closingIn(addMonths(referenceMonth, 1), closingDay),
  };
}
