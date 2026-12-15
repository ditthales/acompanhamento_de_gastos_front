/**
 * Tipos de ciclo, copiados dos contratos do backend (objeto Ciclo, BE-050, BE-053). O
 * `openapi.json` ainda não tem essas rotas; quando tiver, trocar pelos tipos gerados.
 */

/** `planned` = aba `(s)` ou ciclo reaberto; `open` = aba `(a)`, no máximo um; `closed` = fechado. */
export type CycleStatus = 'planned' | 'open' | 'closed';

export interface Cycle {
  id: string;
  label: string;
  /** Dia 1 do mês de referência (`2026-12-01`). Ordena os ciclos. */
  reference_month: string;
  start_date: string;
  end_date: string;
  status: CycleStatus;
  notes: string | null;
  created_at: string;
  closed_at: string | null;
}

/** `GET {ws}/cycles/{id}` (BE-053): o ciclo e os vizinhos pelo `reference_month`. */
export interface CycleDetail extends Cycle {
  previous_id: string | null;
  next_id: string | null;
}

/** `GET {ws}/cycles` (BE-050), mais novo primeiro. */
export interface CycleList {
  items: Cycle[];
}

/** Fatura de um cartão num ciclo (BE-061). */
export interface Statement {
  id: string;
  account_id: string;
  account_name: string;
  closing_date: string;
  due_date: string;
  amount_cents: number;
  transactions_count: number;
  settled_at: string | null;
  settled_amount_cents: number | null;
}
