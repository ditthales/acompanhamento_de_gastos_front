import type { CycleComparison } from '../types';

export interface Change {
  /** Diferença para a média, em centavos. */
  diffCents: number;
  /** Fração da média (0,35 = 35% acima). `null` com média 0 ou negativa: não há do que tirar. */
  ratio: number | null;
}

/** Quanto um valor passou da média (positivo) ou ficou abaixo dela (negativo). */
export function changeVsAverage(valueCents: number, averageCents: number): Change {
  const diffCents = valueCents - averageCents;
  return { diffCents, ratio: averageCents > 0 ? diffCents / averageCents : null };
}

export interface Highlight extends Change {
  categoryId: string | null;
  name: string;
  color: string | null;
  valueCents: number;
  averageCents: number;
}

/** Abaixo de 5% da média, a diferença é do dia a dia e não vira destaque. */
const MIN_RATIO = 0.05;

/**
 * As categorias do ciclo atual que mais se afastaram da média, pela diferença em dinheiro. Sem ciclo
 * atual no período, ou com um ciclo só já começado (a média seria ele mesmo), não há destaque.
 */
export function highlights({ cycles, categories }: CycleComparison, limit = 4): Highlight[] {
  const current = cycles.findIndex((c) => c.status === 'open');
  if (current === -1 || cycles.filter((c) => c.status !== 'planned').length < 2) return [];
  return categories
    .map((category) => {
      const valueCents = category.values_cents[current] ?? 0;
      return {
        categoryId: category.category_id,
        name: category.name,
        color: category.color,
        valueCents,
        averageCents: category.average_cents,
        ...changeVsAverage(valueCents, category.average_cents),
      };
    })
    .filter((h) => h.diffCents !== 0 && (h.ratio === null || Math.abs(h.ratio) >= MIN_RATIO))
    .sort((a, b) => Math.abs(b.diffCents) - Math.abs(a.diffCents))
    .slice(0, limit);
}
