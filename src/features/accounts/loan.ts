import { t } from '@/i18n/pt-BR';
import type { InstallmentPlan } from '@/features/installments/types';
import { amountOf } from '@/features/installments/lib/plan-math';
import { formatMoney } from '@/lib/money';
import type { Account } from './types';

/**
 * Empréstimo sem nenhum parcelamento não gera despesa (FE-124). Um terminado ou cancelado conta: a
 * dívida já passou por aqui. Sem saber os planos (`undefined`), não afirma nada.
 */
export const loanWithoutPlans = (account: Account, plans: InstallmentPlan[] | undefined) =>
  account.kind === 'loan' &&
  account.archived_at === null &&
  plans !== undefined &&
  !plans.some((p) => p.account_id === account.id);

/** "Parcela 6 de 12, R$ 350,00 por mês", ou só a soma se há mais de um em andamento. */
export function loanDetail(account: Account, plans: InstallmentPlan[] | undefined): string | null {
  if (account.kind !== 'loan') return null;
  const active = (plans ?? []).filter(
    (p) => p.account_id === account.id && p.status.state === 'active',
  );
  if (active.length === 0) return null;
  const amount = formatMoney(
    active.reduce((sum, p) => sum + amountOf(p, p.status.current_number), 0),
  );
  const [plan] = active;
  return active.length === 1
    ? t('accounts.loan.current', {
        current: plan!.status.current_number!,
        count: plan!.installments_count,
        amount,
      })
    : t('accounts.loan.monthly', { amount });
}
