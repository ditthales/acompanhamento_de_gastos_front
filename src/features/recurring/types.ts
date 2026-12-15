/**
 * Tipos copiados dos contratos do backend. O `openapi.json` ainda não tem essas rotas; quando tiver,
 * trocar pelos tipos gerados (#43).
 */

import type { TransactionType } from '@/features/transactions/types';

/** Objeto Modelo (BE-090). */
export interface RecurringTemplate {
  id: string;
  type: TransactionType;
  description: string;
  amount_cents: number;
  account_id: string | null;
  category_id: string | null;
  counterparty_person_id: string | null;
  split_rule_id: string | null;
  day_of_month: number;
  starts_on_month: string;
  ends_on_month: string | null;
  archived_at: string | null;
  /** Não arquivado e o mês do ciclo `open` está no intervalo. */
  is_active_now: boolean;
}
