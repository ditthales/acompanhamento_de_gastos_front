/**
 * Tipos copiados dos contratos do backend. O `openapi.json` ainda não tem essas rotas; quando tiver,
 * trocar pelos tipos gerados (#43).
 */

export type TransactionType = 'expense' | 'income';

/** Parte de outra pessoa num lançamento. A minha é `my_amount_cents`. */
export interface TransactionShare {
  person_id: string;
  person_name: string;
  amount_cents: number;
}

/** Objeto Lançamento (BE-070). */
export interface Transaction {
  id: string;
  cycle_id: string;
  type: TransactionType;
  account_id: string | null;
  category_id: string | null;
  description: string;
  /** Diferente de 0. Negativo só em despesa (estorno/crédito). */
  amount_cents: number;
  occurred_on: string;
  due_date: string | null;
  settled_at: string | null;
  /** Calculado: cartão olha a fatura; outras contas, `settled_at`. */
  is_settled: boolean;
  counterparty_person_id: string | null;
  split_rule_id: string | null;
  shares: TransactionShare[];
  my_amount_cents: number;
  installment_plan_id: string | null;
  installment_number: number | null;
  installments_count: number | null;
  recurring_template_id: string | null;
  notes: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface TransactionTotals {
  count: number;
  amount_cents: number;
  my_amount_cents: number;
}

/** `GET {ws}/transactions` (BE-070): página, cursor e totais do filtro inteiro. */
export interface TransactionList {
  items: Transaction[];
  next_cursor: string | null;
  totals: TransactionTotals & {
    by_account: (TransactionTotals & { account_id: string | null })[];
  };
}
