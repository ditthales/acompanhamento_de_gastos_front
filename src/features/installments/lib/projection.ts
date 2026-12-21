import { addMonths } from '@/lib/dates';
import type { InstallmentProjection } from '../types';

export type ProjectionItem = InstallmentProjection['items'][number];
export type ProjectionShare = 'total' | 'mine';

/** O que a série mostra: o total ou a minha parte (pela proporção real da regra, BE-085). */
export const payingOf = (item: ProjectionItem, share: ProjectionShare) =>
  share === 'mine' ? item.my_cents : item.total_cents;

export const endingOf = (item: ProjectionItem, share: ProjectionShare) =>
  share === 'mine' ? item.my_ending_cents : item.ending_cents;

export interface Relief {
  /** Mês em que o(s) plano(s) termina(m). */
  endMonth: string;
  /** Mês seguinte: é nele que a parcela mensal cai. */
  reliefMonth: string;
  amountCents: number;
  count: number;
  beforeCents: number;
  afterCents: number;
}

/**
 * O primeiro alívio: o primeiro mês em que algum plano termina com valor na série escolhida. O
 * plano termina em X e o total cai em X+1, então o destaque usa X+1 ("termina em mai/27" → "em
 * jun/27 cai").
 */
export function firstRelief(items: ProjectionItem[], share: ProjectionShare): Relief | null {
  const item = items.find((i) => i.ending_count > 0 && endingOf(i, share) > 0);
  if (!item) return null;
  const before = payingOf(item, share);
  const amount = endingOf(item, share);
  return {
    endMonth: item.month,
    reliefMonth: addMonths(item.month, 1),
    amountCents: amount,
    count: item.ending_count,
    beforeCents: before,
    afterCents: before - amount,
  };
}
