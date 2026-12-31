import { categoryTree, inScope, type CategoryNode } from '@/features/categories/tree';
import type { Category } from '@/features/categories/types';
import { budgetId, type BudgetItem } from '../types';

/** Limites por categoria (o geral em `GENERAL_BUDGET`), para achar o de cada linha. */
export type Limits = ReadonlyMap<string, number>;

export const toLimits = (items: BudgetItem[]): Limits =>
  new Map(items.map((b) => [budgetId(b.category_id), b.amount_cents]));

export interface BudgetBranch {
  node: CategoryNode;
  children: CategoryNode[];
}

/**
 * As linhas da tela, em árvore: categorias de despesa ativas e, das outras, só as que têm limite.
 * `shown` nulo mostra todas; senão, só as que estão nele.
 */
export function budgetBranches(
  all: Category[],
  limited: ReadonlySet<string>,
  shown: ReadonlySet<string> | null,
): BudgetBranch[] {
  const visible = all.filter(
    (c) =>
      (limited.has(c.id) || (inScope(c, 'expense') && c.archived_at === null)) &&
      (shown === null || shown.has(c.id)),
  );
  const out: BudgetBranch[] = [];
  for (const node of categoryTree(all, visible)) {
    if (node.depth === 1) out.at(-1)!.children.push(node);
    else out.push({ node, children: [] });
  }
  return out;
}

export interface FamilyLimits {
  parentCents: number;
  childrenCents: number;
  /** As filhas somam mais que o pai: pode, mas o do pai vai ser passado antes. */
  exceeds: boolean;
}

/** Pai e filha com limite ao mesmo tempo: os dois são conferidos. `null` quando não é o caso. */
export function familyLimits(
  all: Category[],
  parentId: string,
  limitOf: (id: string) => number | null,
): FamilyLimits | null {
  const parentCents = limitOf(parentId);
  const children = all.filter((c) => c.parent_id === parentId && limitOf(c.id) !== null);
  if (parentCents === null || children.length === 0) return null;
  const childrenCents = children.reduce((sum, c) => sum + limitOf(c.id)!, 0);
  return { parentCents, childrenCents, exceeds: childrenCents > parentCents };
}
