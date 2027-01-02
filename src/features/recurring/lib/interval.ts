import { t } from '@/i18n/pt-BR';
import type { RecurringTemplate } from '../types';

export type IntervalUnit = RecurringTemplate['interval_unit'];
export const INTERVAL_UNITS = ['day', 'week', 'month', 'year'] as const satisfies IntervalUnit[];

export interface Interval {
  interval_unit: IntervalUnit;
  interval_count: number;
}

const MONTHLY: Interval = { interval_unit: 'month', interval_count: 1 };

/** As opções prontas de "Repete" (FE-188). Qualquer outro intervalo é "Personalizado". */
const PRESETS = {
  monthly: MONTHLY,
  quarterly: { interval_unit: 'month', interval_count: 3 },
  semiannual: { interval_unit: 'month', interval_count: 6 },
  annual: { interval_unit: 'year', interval_count: 1 },
} as const satisfies Record<string, Interval>;

export const REPEATS = [...(Object.keys(PRESETS) as (keyof typeof PRESETS)[]), 'custom'] as const;
export type Repeat = (typeof REPEATS)[number];

const same = (a: Interval, b: Interval) =>
  a.interval_unit === b.interval_unit && a.interval_count === b.interval_count;

/**
 * O mensal não tem âncora (D-061 do backend). Olha a âncora, e não o intervalo, porque a lista guardada no
 * aparelho por uma versão anterior não tem nenhum dos dois.
 */
export const isMonthly = (template: Pick<RecurringTemplate, 'anchor_on'>) => !template.anchor_on;

/** 12 meses é "Todo ano". */
const normalized = (i: Interval): Interval =>
  i.interval_unit === 'month' && i.interval_count === 12 ? PRESETS.annual : i;

export function repeatOf(interval: Interval): Repeat {
  const target = normalized(interval);
  return REPEATS.find((r) => r !== 'custom' && same(PRESETS[r], target)) ?? 'custom';
}

/** O intervalo escolhido no formulário. */
export const intervalOf = (repeat: Repeat, every: string, unit: IntervalUnit): Interval =>
  repeat === 'custom' ? { interval_unit: unit, interval_count: Number(every) } : PRESETS[repeat];

/** "Todo ano", "A cada 45 dias". */
export function intervalText(interval: Interval): string {
  const { interval_unit: unit, interval_count: count } = normalized(interval);
  return count === 1
    ? t(`recurring.interval.one.${unit}`)
    : t(`recurring.interval.many.${unit}`, { count });
}

export const isMonthlyInterval = (interval: Interval) => same(interval, MONTHLY);
