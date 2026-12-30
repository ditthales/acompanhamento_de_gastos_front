import { Button, Group, Skeleton, Stack, Text, Title, UnstyledButton } from '@mantine/core';
import { IconChevronDown } from '@tabler/icons-react';
import { useId, useState } from 'react';
import { errorMessage } from '@/api/errors';
import { CycleBadge } from '@/components/CycleBadge';
import { MoneyText } from '@/components/MoneyText';
import {
  absMoney,
  agreementText,
  cycleAgreement,
  cycleAmount,
  cycleLineLabel,
  cycleLines,
  type BalanceLineKind,
  type LinkedCycles,
} from '@/features/people/balance';
import classes from '@/features/people/components/CycleBalance.module.css';
import { isFixed, originText } from '@/features/people/ledger';
import { t } from '@/i18n/pt-BR';
import { type CycleBadgeKind } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { useDebtItems } from '../hooks/useDebts';
import { ownerView } from '../lib/owner-view';
import type { DebtCycle, DebtItem } from '../types';
import { debtDirection } from './DebtPhrase';

export interface DebtCycleRowProps {
  personId: string;
  owner: string;
  cycle: DebtCycle;
  badge: CycleBadgeKind;
  /** Nomes dos ciclos de onde o saldo veio e para onde foi. */
  linked: LinkedCycles;
  /** Já aparece aberto: o ciclo atual. */
  startsOpen: boolean;
}

/** O que veio de outro ciclo ou vai para ele: o resto já tem coluna. */
const NOTE_KINDS: BalanceLineKind[] = ['carriedIn', 'forecast', 'carriedOut', 'deferred'];

/**
 * Um ciclo da minha conta com alguém (FE-143): as linhas do extrato (FE-070) vistas do outro lado, sem
 * o que é só do dono (valor da compra, conta, categoria e notas nem chegam da API). Com valor combinado, o que conta é ele, como no extrato (FE-164).
 */
export function DebtCycleRow({
  personId,
  owner,
  cycle,
  badge,
  linked,
  startsOpen,
}: DebtCycleRowProps) {
  const [open, setOpen] = useState(startsOpen);
  const detailId = useId();
  const amount = cycleAmount(cycle);
  const direction = debtDirection(amount);
  const transferred = direction === 'settled' && cycle.carried_out_cents !== 0;
  const agreement = cycleAgreement(ownerView(cycle));
  const notes = cycleLines(ownerView(cycle)).filter((line) => NOTE_KINDS.includes(line.kind));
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
            <span className={classes.balance}>{absMoney(amount)}</span>
          </span>
          {(agreement || notes.length > 0) && (
            <span className={classes.notes}>
              {agreement && (
                <span className={classes.note} data-kind="agreement">
                  {' '}
                  {t('people.agreement.label')}{' '}
                  <span className={classes.noteAmount}>{agreementText(agreement)}</span>
                  {agreement.missing !== null &&
                    `, ${t('people.agreement.missing', { amount: formatMoney(agreement.missing) })}`}
                </span>
              )}
              {notes.map(({ kind, cents }) => (
                <span key={kind} className={classes.note} data-kind={kind}>
                  {' '}
                  {cycleLineLabel(kind, owner, linked)}{' '}
                  <span className={classes.noteAmount}>{formatMoney(cents)}</span>
                  {kind === 'forecast' && `, ${t('people.balanceLines.canChange')}`}
                </span>
              ))}
            </span>
          )}
        </UnstyledButton>
      </h2>
      {open && (
        <div id={detailId} className={classes.detail}>
          <DebtCycleDetail personId={personId} owner={owner} cycle={cycle} linked={linked} />
        </div>
      )}
    </li>
  );
}

function DebtCycleDetail({
  personId,
  owner,
  cycle,
  linked,
}: Pick<DebtCycleRowProps, 'personId' | 'owner' | 'cycle' | 'linked'>) {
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
  // Prestações e recorrentes primeiro, como no extrato (D-053); em cada grupo, a ordem da API, por data.
  const of = (...kinds: DebtItem['kind'][]) =>
    query.data
      .filter((i) => kinds.includes(i.kind))
      .sort((a, b) => Number(isFixed(b)) - Number(isFixed(a)));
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
      <Reckoning owner={owner} cycle={cycle} items={query.data} linked={linked} />
    </Stack>
  );
}

/** A linha abaixo da descrição: de onde vem o valor e quando, como no extrato. */
function origin(item: DebtItem): string | undefined {
  const what = () => {
    if (item.kind === 'payment') return null;
    if (item.is_paid) return t('debts.items.paid');
    if (item.kind === 'share') return t('debts.items.share');
    if (item.kind === 'paid_by_me') return t('debts.items.paidByMe');
    return null;
  };
  return originText(what(), item.occurred_on, isFixed(item));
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
        {items.map((item, index) => {
          const note = origin(item);
          return (
            // Os itens não têm id: a API não o mostra. A lista só muda inteira.
            <li key={index}>
              <span className={classes.item}>
                {item.kind === 'payment'
                  ? t(item.amount_cents < 0 ? 'debts.items.iPaid' : 'debts.items.theyPaid', {
                      owner,
                    })
                  : item.description}{' '}
                {item.installment_number !== null && item.installments_count !== null && (
                  <span className={classes.installment}>
                    {t('debts.items.installment', {
                      number: item.installment_number,
                      total: item.installments_count,
                    })}
                  </span>
                )}{' '}
                {note && <span className={classes.origin}>{note}</span>}
              </span>{' '}
              <MoneyText cents={sign(item) * item.amount_cents} />
            </li>
          );
        })}
      </ul>
      {total !== undefined && (
        <p className={classes.sideTotal}>
          <span>{t('debts.items.total')}</span> <MoneyText cents={total} />
        </p>
      )}
    </section>
  );
}

/** A conta que dá o valor do ciclo, parcela por parcela, com o nome dos ciclos de onde veio. */
function Reckoning({
  owner,
  cycle,
  items,
  linked,
}: {
  owner: string;
  cycle: DebtCycle;
  items: DebtItem[];
  linked: LinkedCycles;
}) {
  const amount = cycleAmount(cycle);
  const direction = debtDirection(amount);
  const agreement = cycleAgreement(ownerView(cycle));
  const carried = (kind: 'carried_in' | 'carried_out') =>
    items
      .filter((item) => item.kind === kind)
      .map((item) => ({
        label: t(
          kind === 'carried_in' ? 'people.balanceLines.previous' : 'debts.lines.carried_out',
          {
            cycle: item.description ?? '',
          },
        ),
        cents: item.amount_cents,
      }));
  const lines: { label: string; cents: number; forecast?: boolean }[] = [
    ...carried('carried_in'),
    {
      label: `${cycleLineLabel('forecast', owner, linked)}, ${t('people.balanceLines.canChange')}`,
      cents: cycle.forecast_in_cents,
      forecast: true,
    },
    { label: t('debts.lines.owed'), cents: cycle.owed_cents },
    { label: t('debts.lines.owedToMe', { owner }), cents: -cycle.owed_to_me_cents },
    { label: t('debts.lines.paid'), cents: -cycle.paid_cents },
    { label: t('debts.lines.received', { owner }), cents: cycle.received_cents },
    ...carried('carried_out'),
    { label: cycleLineLabel('deferred', owner, linked), cents: -cycle.deferred_cents },
  ].filter((line) => line.cents !== 0);
  return (
    <section>
      <Title order={3} size="h5" mb="xs">
        {t('debts.lines.title')}
      </Title>
      <dl className={classes.reckoning}>
        {lines.map(({ label, cents, forecast }) => (
          <div key={label} className={forecast ? classes.forecast : undefined}>
            <dt>{label}</dt>
            <dd>{formatMoney(cents)}</dd>
          </div>
        ))}
        {agreement && (
          <div className={classes.agreement}>
            <dt>{t('people.agreement.label')}</dt>
            <dd>{agreementText(agreement)}</dd>
          </div>
        )}
        <div className={classes.result} data-direction={direction}>
          <dt>{t(`debts.lines.${direction}`, { owner })}</dt>
          <dd>{absMoney(amount)}</dd>
        </div>
      </dl>
    </section>
  );
}
