/**
 * Tipos copiados dos contratos do backend. O `openapi.json` ainda não tem essas rotas; quando tiver,
 * trocar pelos tipos gerados (#43).
 */

export type CategoryScope = 'expense' | 'income' | 'both';

/** Objeto Categoria (BE-035). */
export interface Category {
  id: string;
  parent_id: string | null;
  /** Código curto da planilha (`CF`, `MC`), em maiúsculas. Opcional no backend (BE-036). */
  code: string | null;
  name: string;
  scope: CategoryScope;
  /** `#RRGGBB`. Subcategoria sem cor própria chega com a cor do pai (BE-036). */
  color: string | null;
  sort_order: number;
  archived_at: string | null;
}
