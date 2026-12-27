import { Anchor, CloseButton, Skeleton, Stack, Text } from '@mantine/core';
import { Link } from 'react-router';
import { errorMessage } from '@/api/errors';
import { t } from '@/i18n/pt-BR';
import { formatMonth } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { useInstallmentPlans } from '../hooks/useInstallmentPlans';
import { planPlace } from '../lib/place';
import classes from './Projection.module.css';

/**
 * Os planos que terminam num mês (FE-063): `GET installment-plans?state=all` filtrado no cliente
 * por `last_reference_month` igual ao mês e não cancelado. Com `state=active` os planos que ainda
 * não começaram ficariam de fora; assim a lista tem o mesmo número de planos que `ending_count`.
 */
export function EndingPlans({ month, onClose }: { month: string; onClose: () => void }) {
  const query = useInstallmentPlans({ state: 'all' });
  const plans = (query.data?.items ?? []).filter(
    (p) => p.last_reference_month === month && p.cancelled_at === null,
  );
  const title = t('projection.ending.title', { month: formatMonth(month) });

  return (
    <section className={classes.ending} aria-label={title}>
      <div className={classes.endingHead}>
        <h2 className={classes.endingTitle}>{title}</h2>
        <CloseButton aria-label={t('projection.ending.close')} onClick={onClose} />
      </div>
      {query.isLoadingError ? (
        <Text role="alert" size="sm">
          {t('projection.ending.error')} {errorMessage(query.error)}
        </Text>
      ) : !query.data ? (
        <Stack gap={6} role="status" aria-label={t('projection.ending.loading')}>
          <Skeleton height={20} />
          <Skeleton height={20} />
        </Stack>
      ) : (
        <ul className={classes.endingList}>
          {plans.map((plan) => (
            <li key={plan.id}>
              <Anchor component={Link} to={`/prestacoes/${encodeURIComponent(plan.id)}`} fw={600}>
                {plan.description}
              </Anchor>
              <span className={classes.endingMeta}>
                {planPlace(plan)},{' '}
                {t('projection.ending.item', {
                  count: plan.installments_count,
                  amount: formatMoney(plan.installment_amount_cents),
                })}
                {plan.status.responsibility === 'shared' &&
                  `, ${t('projection.ending.mine', {
                    amount: formatMoney(plan.status.my_installment_cents),
                  })}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
