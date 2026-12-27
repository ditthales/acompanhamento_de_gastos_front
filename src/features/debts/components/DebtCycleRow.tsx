import { Button, Group, Skeleton, Stack, Text, Title, UnstyledButton } from '@mantine/core';
import { IconChevronDown } from '@tabler/icons-react';
import { useId, useState } from 'react';
import { errorMessage } from '@/api/errors';
import { CycleBadge } from '@/components/CycleBadge';
import { MoneyText } from '@/components/MoneyText';
import { absMoney } from '@/features/people/balance';
import classes from '@/features/people/components/CycleBalance.module.css';
import { t } from '@/i18n/pt-BR';
import { formatDate, type CycleBadgeKind } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { useDebtItems } from '../hooks/useDebts';
import type { DebtCycle, DebtItem } from '../types';
import { debtDirection } from './DebtPhrase';

const shortDate = (date: string | null) => (date ? formatDate(date).slice(0, 5) : '');

export interface DebtCycleRowProps {
  personId: string;
  owner: string;
  cycle: DebtCycle;
  badge: CycleBadgeKind;
  /** Já aparece aberto: o ciclo atual. */
  startsOpen: boolean;
}

/**
 * Um ciclo da minha conta com alguém (FE-143): as linhas do extrato (FE-070) vistas do outro lado, sem
 * o que é só do dono (valor da compra, conta, categoria e notas nem chegam da API).
 */
export function DebtCycleRow({ personId, owner, cycle, badge, startsOpen }: DebtCycleRowProps) {
  const [open, setOpen] = useState(startsOpen);
  const detailId = useId();
  const direction = debtDirection(cycle.balance_cents);
  const transferred = direction === 'settled' && cycle.carried_out_cents !== 0;
  return (
    <li className={classes.cycle} data-direction={direction}>
      <h2 className={classes.heading}>
        <UnstyledButton
          className={classes.summary}
          aria-expanded={open}
          aria-controls={open ? detailId : undefined}
          onClick={() => setOpen(!open)}
        >
          <IconChevronDown
            className={classes.chevron}
            data-open={open || undefined}
            size={18}
            aria-hidden="true"
          />
          <span className={classes.label}>
            {cycle.label} <CycleBadge kind={badge} />
          </span>
          <span className={classes.figure}>
            <span className={classes.figureLabel}>{t('debts.cycle.owed')} </span>
            <MoneyText cents={cycle.owed_cents} />
          </span>{' '}
          <span className={classes.figure}>
            <span className={classes.figureLabel}>{t('debts.cycle.paid')} </span>
            <MoneyText cents={cycle.paid_cents} />
          </span>{' '}
          <span className={classes.figure} data-balance>
            <span className={classes.figureLabel}>
              {t(transferred ? 'debts.cycle.transferred' : `debts.cycle.${direction}`, {
                owner,
              })}{' '}
            </span>
            <span className={classes.balance}>{absMoney(cycle.balance_cents)}</span>
          </span>
        </UnstyledButton>
      </h2>
      {open && (
        <div id={detailId} className={classes.detail}>
          <DebtCycleDetail personId={personId} owner={owner} cycle={cycle} />
        </div>
      )}
    </li>
  );
}

function DebtCycleDetail({
  personId,
  owner,
  cycle,
}: Pick<DebtCycleRowProps, 'personId' | 'owner' | 'cycle'>) {
  const query = useDebtItems(personId, cycle.cycle_id);
  if (query.isLoadingError) {
    return (
      <Group gap="sm">
        <Text role="alert" size="sm">
          {t('debts.cycle.error')} {errorMessage(query.error)}
        </Text>
        <Button variant="default" size="xs" onClick={() => void query.refetch()}>
          {t('actions.retry')}
        </Button>
      </Group>
    );
  }
  if (!query.data) {
    return (
      <Stack gap="xs" role="status" aria-label={t('app.loading')}>
        <Skeleton height={20} width={90} />
        <Skeleton height={64} />
      </Stack>
    );
  }
  const of = (...kinds: DebtItem['kind'][]) => query.data.filter((i) => kinds.includes(i.kind));
  const iPay = of('share', 'charge');
  const theyPay = of('paid_by_me', 'credit');
  const payments = of('payment');
  return (
    <Stack gap="lg">
      {(iPay.length > 0 || theyPay.length > 0) && (
        <div className={theyPay.length > 0 && iPay.length > 0 ? classes.ledger : classes.single}>
          {iPay.length > 0 && (
            <Items
              title={t('debts.items.iPay', { owner })}
              items={iPay}
              total={cycle.owed_cents}
              owner={owner}
            />
          )}
          {theyPay.length > 0 && (
            <Items
              title={t('debts.items.theyPay', { owner })}
              items={theyPay}
              total={cycle.owed_to_me_cents}
              owner={owner}
            />
          )}
        </div>
      )}
      {payments.length > 0 && (
        <div className={classes.single}>
          <Items title={t('debts.items.payments')} items={payments} owner={owner} />
        </div>
      )}
      <Reckoning owner={owner} cycle={cycle} items={query.data} />
    </Stack>
  );
}

/** A linha abaixo da descrição: de onde vem o valor e quando. */
function origin(item: DebtItem): string {
  const date = shortDate(item.occurred_on);
  if (item.kind === 'payment') return date;
  if (item.is_paid) return t('debts.items.paidOn', { date });
  if (item.kind === 'share') return t('debts.items.share', { date });
  if (item.kind === 'paid_by_me') return t('debts.items.paidByMe', { date });
  return date;
}

function Items({
  title,
  items,
  total,
  owner,
}: {
  title: string;
  items: DebtItem[];
  total?: number;
  owner: string;
}) {
  const titleId = useId();
  // Estorno é o contrário do seu lado; pagamento já diz quem pagou.
  const sign = (item: DebtItem) =>
    item.kind === 'payment'
      ? Math.sign(item.amount_cents)
      : item.kind === 'share' || item.kind === 'charge'
        ? 1
        : -1;
  return (
    <section className={classes.side}>
      <Title order={3} size="h5" id={titleId}>
        {title}
      </Title>
      <ul className={classes.items} aria-labelledby={titleId}>
        {items.map((item, index) => (
          // Os itens não têm id: a API não o mostra. A lista só muda inteira.
          <li key={index}>
            <span className={classes.item}>
              {item.kind === 'payment'
                ? t(item.amount_cents < 0 ? 'debts.items.iPaid' : 'debts.items.theyPaid', { owner })
                : item.description}{' '}
              {item.installment_number !== null && item.installments_count !== null && (
                <span className={classes.installment}>
                  {t('debts.items.installment', {
                    number: item.installment_number,
                    total: item.installments_count,
                  })}
                </span>
              )}{' '}
              <span className={classes.origin}>{origin(item)}</span>
            </span>{' '}
            <MoneyText cents={sign(item) * item.amount_cents} />
          </li>
        ))}
      </ul>
      {total !== undefined && (
        <p className={classes.sideTotal}>
          <span>{t('debts.items.total')}</span> <MoneyText cents={total} />
        </p>
      )}
    </section>
  );
}

/** A conta que dá o saldo do ciclo, parcela por parcela, com o nome dos ciclos de onde veio. */
function Reckoning({
  owner,
  cycle,
  items,
}: {
  owner: string;
  cycle: DebtCycle;
  items: DebtItem[];
}) {
  const direction = debtDirection(cycle.balance_cents);
  const carried = (kind: 'carried_in' | 'carried_out') =>
    items
      .filter((item) => item.kind === kind)
      .map((item) => ({
        label: t(`debts.lines.${kind}`, { cycle: item.description ?? '' }),
        cents: item.amount_cents,
      }));
  const lines = [
    ...carried('carried_in'),
    { label: t('debts.lines.owed'), cents: cycle.owed_cents },
    { label: t('debts.lines.owedToMe', { owner }), cents: -cycle.owed_to_me_cents },
    { label: t('debts.lines.paid'), cents: -cycle.paid_cents },
    { label: t('debts.lines.received', { owner }), cents: cycle.received_cents },
    ...carried('carried_out'),
  ].filter((line) => line.cents !== 0);
  return (
    <section>
      <Title order={3} size="h5" mb="xs">
        {t('debts.lines.title')}
      </Title>
      <dl className={classes.reckoning}>
        {lines.map(({ label, cents }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{formatMoney(cents)}</dd>
          </div>
        ))}
        <div className={classes.result} data-direction={direction}>
          <dt>{t(`debts.lines.${direction}`, { owner })}</dt>
          <dd>{absMoney(cycle.balance_cents)}</dd>
        </div>
      </dl>
    </section>
  );
}
