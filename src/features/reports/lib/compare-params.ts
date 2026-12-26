import type { GroupBy, Share } from '@/features/dashboard/hooks/useCategoryTotals';
import { monthsBetween } from '@/lib/dates';

/** Os períodos prontos, em ciclos já começados. */
export const LAST_OPTIONS = [6, 12, 24] as const;
export type Last = (typeof LAST_OPTIONS)[number];

/** O máximo que o BE-161 aceita num intervalo. */
export const MAX_MONTHS = 24;

/** Os últimos `last` ciclos, ou um intervalo de meses (`YYYY-MM`), que inclui os planejados. */
export type Period = { last: Last } | { from: string; to: string };

export interface CompareParams {
  period: Period;
  groupBy: GroupBy;
  share: Share;
  /** Categoria mostrada sozinha no gráfico; `none` = sem categoria. */
  category: string | null;
}

const MONTH = /^(19|20)\d{2}-(0[1-9]|1[0-2])$/;

/** Lê a URL. O que falta ou não vale cai no padrão, que fica fora dela. */
export function readCompareParams(params: URLSearchParams): CompareParams {
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const last = LAST_OPTIONS.find((n) => String(n) === params.get('last'));
  return {
    period: MONTH.test(from) && MONTH.test(to) ? { from, to } : { last: last ?? 6 },
    groupBy: params.get('group_by') === 'parent' ? 'parent' : 'category',
    share: params.get('share') === 'mine' ? 'mine' : 'total',
    category: params.get('categoria'),
  };
}

export function writePeriod(params: URLSearchParams, period: Period): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const key of ['last', 'from', 'to']) next.delete(key);
  if ('from' in period) {
    next.set('from', period.from);
    next.set('to', period.to);
  } else if (period.last !== 6) {
    next.set('last', String(period.last));
  }
  return next;
}

export type PeriodProblem = 'inverted' | 'tooLong';

/** Por que o intervalo não pode ser consultado, ou `null`. */
export function periodProblem(period: Period): PeriodProblem | null {
  if (!('from' in period)) return null;
  const months = monthsBetween(`${period.from}-01`, `${period.to}-01`);
  if (months < 0) return 'inverted';
  return months + 1 > MAX_MONTHS ? 'tooLong' : null;
}

/** Os parâmetros da API. `share` vai sempre: o padrão dela é a minha parte, e o da tela é o total. */
export const toReportQuery = ({ period, groupBy, share }: Omit<CompareParams, 'category'>) => ({
  ...('from' in period
    ? { from: `${period.from}-01`, to: `${period.to}-01` }
    : { last: period.last }),
  group_by: groupBy,
  share,
});
