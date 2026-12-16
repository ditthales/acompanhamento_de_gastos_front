/**
 * Tipos copiados dos contratos do backend. O `openapi.json` ainda não tem essas rotas; quando tiver,
 * trocar pelos tipos gerados (#43).
 */

/** Pessoa (BE-023). `balance_cents` só vem na lista: positivo, ela me deve; negativo, eu devo. */
export interface Person {
  id: string;
  name: string;
  is_self: boolean;
  notes: string | null;
  archived_at: string | null;
  balance_cents?: number;
}
