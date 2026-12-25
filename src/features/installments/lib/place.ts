import { t } from '@/i18n/pt-BR';
import type { InstallmentPlan } from '../types';

/** O "local" de uma prestação: a conta, a pessoa para quem vai o dinheiro (FE-136) ou as duas. */
export function planPlace(
  plan: Pick<InstallmentPlan, 'account_name' | 'counterparty_person_name'>,
): string {
  const { account_name: account, counterparty_person_name: person } = plan;
  if (!person) return account ?? '';
  return account
    ? t('installments.place.both', { account, person })
    : t('installments.place.person', { person });
}
