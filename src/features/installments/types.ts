/**
 * Tipos copiados dos contratos do backend. O `openapi.json` ainda não tem essas rotas; quando tiver,
 * trocar pelos tipos gerados (#43).
 */

export type PlanState = 'active' | 'not_started' | 'finished' | 'cancelled';
export type Responsibility = 'mine' | 'shared' | 'others';

/** Situação do plano num mês de referência (`installment_status()`). */
export interface PlanStatus {
  reference_month: string;
  state: PlanState;
  current_number: number | null;
  remaining: number;
  outstanding_cents: number;
  my_ratio: number;
  my_installment_cents: number;
  my_outstanding_cents: number;
  responsibility: Responsibility;
}

/** Objeto Plano (BE-080). */
export interface InstallmentPlan {
  id: string;
  description: string;
  account_id: string;
  account_name: string;
  category_id: string | null;
  split_rule_id: string | null;
  installment_amount_cents: number;
  installments_count: number;
  first_reference_month: string;
  last_reference_month: string;
  total_amount_cents: number;
  purchase_date: string | null;
  cancelled_at: string | null;
  status: PlanStatus;
}
