/**
 * Tipos copiados dos contratos do backend. O `openapi.json` ainda não tem essas rotas; quando tiver,
 * trocar pelos tipos gerados (#43).
 */

export type CategoryScope = 'expense' | 'income' | 'both';

/** Objeto Categoria (BE-035). */
export interface Category {
  id: string;
  parent_id: string | null;
  /** Código curto da planilha (`CF`, `MC`). */
  code: string;
  name: string;
  scope: CategoryScope;
  color: string | null;
  sort_order: number;
  archived_at: string | null;
}
