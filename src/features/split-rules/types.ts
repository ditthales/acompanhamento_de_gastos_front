/**
 * Tipos copiados dos contratos do backend. O `openapi.json` ainda não tem essas rotas; quando tiver,
 * trocar pelos tipos gerados (#43).
 */

export type SplitMethod = 'equal' | 'percent' | 'income_proportional';

export interface SplitParticipant {
  person_id: string;
  person_name: string;
  is_self: boolean;
  percent: number | null;
  income_cents: number | null;
  /** De `split_rule_ratios(id)`, só leitura. */
  ratio: number;
}

/** Objeto Regra (BE-040). */
export interface SplitRule {
  id: string;
  name: string;
  method: SplitMethod;
  archived_at: string | null;
  participants: SplitParticipant[];
}
