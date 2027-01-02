import { Text } from '@mantine/core';
import type { ReactNode } from 'react';
import { useSession } from '@/features/auth/session';
import { useCategories } from '@/features/categories/api';
import { RecurringForm } from '@/features/recurring/components/RecurringForm';
import { useRecurringList } from '@/features/recurring/hooks/useRecurring';
import { intervalText, isMonthly } from '@/features/recurring/lib/interval';
import type { RecurringFormValues } from '@/features/recurring/schemas';
import type { RecurringTemplate } from '@/features/recurring/types';
import { t } from '@/i18n/pt-BR';
import { todayIn } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { EntryStep } from '../components/EntryStep';
import { RECURRING_SUGGESTIONS, recurringInitial, remaining } from '../suggestions';

function detail(item: RecurringTemplate): string {
  const vars = {
    type: t(`recurring.fields.types.${item.type}`),
    amount: formatMoney(item.amount_cents),
  };
  if (!isMonthly(item)) {
    return t('onboarding.recurring.detailInterval', {
      ...vars,
      interval: intervalText(item).toLowerCase(),
    });
  }
  return item.day_of_month === null
    ? t('onboarding.recurring.detail', vars)
    : t('onboarding.recurring.detailDay', { ...vars, day: item.day_of_month });
}

/**
 * Passo 4: o que se repete todo mês. Começa no mês corrente e não é lançado em ciclo nenhum
 * (`apply_to_open_cycles: false`): o ciclo do passo 5 já nasce com eles (BE-094).
 */
export function RecurringStep({ footer }: { footer: ReactNode }) {
  const { user } = useSession();
  const query = useRecurringList();
  const categories = useCategories().data ?? [];
  const items = query.data?.items.filter((r) => r.archived_at === null);

  return (
    <EntryStep<RecurringTemplate, Partial<RecurringFormValues>>
      query={query}
      entries={items?.map((r) => ({
        id: r.id,
        name: r.description,
        detail: detail(r),
        value: r,
      }))}
      listLabel={t('onboarding.recurring.list')}
      suggestions={remaining(
        RECURRING_SUGGESTIONS,
        (s) => s.description,
        (items ?? []).map((r) => r.description),
      ).map((s) => ({ label: s.description, initial: recurringInitial(s, categories) }))}
      addLabel={t('onboarding.recurring.add')}
      newTitle={t('recurring.newTitle')}
      renderForm={(target, close) => (
        <RecurringForm
          compact
          template={target.value}
          initial={target.initial}
          currentMonth={`${todayIn(user?.timezone).slice(0, 7)}-01`}
          onDone={close}
        />
      )}
      summary={
        query.data && (
          <Text size="sm" c="dimmed">
            {t('onboarding.recurring.totals', {
              income: formatMoney(query.data.totals.income_cents),
              expense: formatMoney(query.data.totals.expense_cents),
            })}
          </Text>
        )
      }
      footer={footer}
    />
  );
}
