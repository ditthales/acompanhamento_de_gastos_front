import type { ReactNode } from 'react';
import { AccountForm } from '@/features/accounts/components/AccountForm';
import { useAccountList } from '@/features/accounts/hooks/useAccounts';
import { byAccountOrder } from '@/features/accounts/order';
import { loanDetail, loanWithoutPlans } from '@/features/accounts/loan';
import type { AccountFormValues } from '@/features/accounts/schemas';
import type { Account } from '@/features/accounts/types';
import { useInstallmentPlans } from '@/features/installments/hooks/useInstallmentPlans';
import type { InstallmentPlan } from '@/features/installments/types';
import { t } from '@/i18n/pt-BR';
import { colorOrNeutral } from '@/lib/color';
import { EntryStep } from '../components/EntryStep';
import { ACCOUNT_SUGGESTIONS, remaining } from '../suggestions';

function detail(account: Account, plans: InstallmentPlan[] | undefined): string {
  const installment = loanDetail(account, plans);
  if (installment) return installment;
  if (loanWithoutPlans(account, plans)) return t('accounts.loan.missing');
  const kind = t(`accounts.kinds.${account.kind}`);
  if (account.due_day === null) return kind;
  return account.closing_day === null
    ? t('accounts.dueOnly', { due: account.due_day })
    : t('accounts.cardDays', { closing: account.closing_day, due: account.due_day });
}

/** Passo 1: cartões e contas, com o formulário do FE-020 em modo compacto. */
export function AccountsStep({ footer }: { footer: ReactNode }) {
  const query = useAccountList();
  const plans = useInstallmentPlans({ state: 'all' }).data?.items;
  const accounts = query.data?.filter((a) => a.archived_at === null).sort(byAccountOrder);
  const nextOrder = Math.max(0, ...(query.data ?? []).map((a) => a.sort_order)) + 1;

  return (
    <EntryStep<Account, Partial<AccountFormValues>>
      query={query}
      entries={accounts?.map((a) => ({
        id: a.id,
        name: a.name,
        detail: detail(a, plans),
        color: colorOrNeutral(a.color),
        value: a,
      }))}
      listLabel={t('onboarding.accounts.list')}
      suggestions={remaining(
        ACCOUNT_SUGGESTIONS,
        (s) => s.name!,
        (accounts ?? []).map((a) => a.name),
      ).map((s) => ({ label: s.name!, initial: s }))}
      addLabel={t('onboarding.accounts.add')}
      newTitle={t('accounts.newTitle')}
      renderForm={(target, close) => (
        <AccountForm
          compact
          account={target.value}
          initial={target.initial}
          sortOrder={nextOrder}
          onDone={close}
        />
      )}
      footer={footer}
    />
  );
}
