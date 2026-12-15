import type { Category, CategoryScope } from './types';

/** Categoria com o caminho na árvore: `Transporte › Gasolina`. */
export interface CategoryNode extends Category {
  path: string;
  depth: 0 | 1;
}

const byOrder = (a: Category, b: Category) =>
  a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'pt-BR');

/** A categoria cabe no escopo: `expense` e `income` sempre incluem as `both`. */
export function inScope(category: Category, scope: Exclude<CategoryScope, 'both'> | undefined) {
  return !scope || category.scope === scope || category.scope === 'both';
}

/**
 * Lista em ordem de árvore: cada pai seguido das filhas, todos por `sort_order`. Filha cujo pai
 * não está na lista (arquivado ou de outro escopo) vai para o nível de cima, com o caminho
 * completo quando o pai é conhecido.
 */
export function categoryTree(all: Category[], visible: Category[] = all): CategoryNode[] {
  const byId = new Map(all.map((c) => [c.id, c]));
  const visibleIds = new Set(visible.map((c) => c.id));
  const children = new Map<string, Category[]>();
  const roots: Category[] = [];
  for (const c of visible) {
    if (c.parent_id && visibleIds.has(c.parent_id)) {
      children.set(c.parent_id, [...(children.get(c.parent_id) ?? []), c]);
    } else {
      roots.push(c);
    }
  }
  const out: CategoryNode[] = [];
  for (const root of roots.sort(byOrder)) {
    const parent = root.parent_id ? byId.get(root.parent_id) : undefined;
    out.push({ ...root, depth: 0, path: parent ? `${parent.name} › ${root.name}` : root.name });
    for (const child of (children.get(root.id) ?? []).sort(byOrder)) {
      out.push({ ...child, depth: 1, path: `${root.name} › ${child.name}` });
    }
  }
  return out;
}
