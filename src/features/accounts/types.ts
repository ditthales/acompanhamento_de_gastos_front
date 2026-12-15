/**
 * Tipos copiados dos contratos do backend. O `openapi.json` ainda não tem essas rotas; quando tiver,
 * trocar pelos tipos gerados (#43).
 */

export type AccountKind = 'credit_card' | 'checking' | 'cash' | 'loan' | 'other';

/** Objeto Conta (BE-030). */
export interface Account {
  id: string;
  name: string;
  kind: AccountKind;
  institution: string | null;
  /** 1 a 31. Sugere o ciclo de uma compra (BE-051). */
  closing_day: number | null;
  /** 1 a 31. Obrigatório em `credit_card`. */
  due_day: number | null;
  credit_limit_cents: number | null;
  /** `#RRGGBB`. */
  color: string | null;
  sort_order: number;
  archived_at: string | null;
}
