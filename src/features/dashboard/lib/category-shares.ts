import type { CategoryTotal } from '@/features/cycles/types';
import { shownCents, type Share } from '../hooks/useCategoryTotals';

/**
 * A fração de cada categoria (FE-147), na ordem dos itens. O `percent` da API divide pelo total, que um
 * estorno reduz: aí as positivas passariam de 100%. Com alguma negativa, a conta é sobre a soma das
 * positivas, como na pizza, e a negativa fica sem fração (`null`).
 */
export function categoryShares(items: CategoryTotal[], share: Share): (number | null)[] {
  const values = items.map((item) => shownCents(item, share));
  if (values.every((v) => v >= 0)) return items.map((item) => item.percent);
  const positive = values.reduce((sum, v) => sum + Math.max(v, 0), 0);
  return values.map((v) => (v < 0 ? null : positive === 0 ? 0 : v / positive));
}
