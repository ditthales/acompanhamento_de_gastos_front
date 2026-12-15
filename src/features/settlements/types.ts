/**
 * Tipos copiados dos contratos do backend. O `openapi.json` ainda não tem essas rotas; quando tiver,
 * trocar pelos tipos gerados (#43).
 */

/** Objeto Acerto (BE-100). Positivo: a pessoa me pagou; negativo: eu paguei a ela. */
export interface Settlement {
  id: string;
  person_id: string;
  person_name: string;
  cycle_id: string;
  account_id: string | null;
  amount_cents: number;
  settled_on: string;
  notes: string | null;
  created_at: string;
}
