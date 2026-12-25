import { Anchor, Title, VisuallyHidden } from '@mantine/core';
import { useId } from 'react';
import { Link } from 'react-router';
import { MoneyText } from '@/components/MoneyText';
import type { PersonBalances } from '@/features/settlements/types';
import { t } from '@/i18n/pt-BR';
import { formatDate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import {
  absMoney,
  balanceDirection,
  balanceLineLabel,
  balanceLines,
  type LinkedCycles,
} from '../balance';
import classes from './CycleBalance.module.css';

type Detail = NonNullable<PersonBalances['detail']>;
type Entry = Detail['incomes'][number];

interface LedgerItem {
  id: string;
  description: string;
  /** "3 de 12", quando o item é uma parcela (FE-133). */
  installment?: string;
  /** De onde vem o valor: a parte de uma compra, o vencimento, ou se já foi pago. */
  origin: string;
  occurredOn: string;
  cents: number;
}

const shortDate = (date: string) => formatDate(date).slice(0, 5);

const byDate = (items: LedgerItem[]) =>
  items.sort((a, b) => a.occurredOn.localeCompare(b.occurredOn));

/** "4 de 10", só quando o item é uma parcela. */
function installmentOf(item: {
  installment_number: number | null;
  installments_count: number | null;
}): Pick<LedgerItem, 'installment'> {
  if (item.installment_number === null || item.installments_count === null) return {};
  return {
    installment: t('people.statement.ledger.installment', {
      number: item.installment_number,
      total: item.installments_count,
    }),
  };
}

function entryItem(entry: Entry, settledLabel: string): LedgerItem {
  return {
    id: entry.transaction_id,
    description: entry.description,
    ...installmentOf(entry),
    origin: entry.is_settled
      ? settledLabel
      : entry.due_date
        ? t('people.statement.ledger.due', { date: shortDate(entry.due_date) })
        : shortDate(entry.occurred_on),
    occurredOn: entry.occurred_on,
    cents: entry.amount_cents,
  };
}

/** O que ela me paga: as partes dela nas minhas compras e as receitas que vêm dela. */
function theyPayItems({ shares, incomes }: Detail): LedgerItem[] {
  return byDate([
    ...shares.map((s) => ({
      id: s.transaction_id,
      description: s.description,
      ...installmentOf(s),
      origin: t('people.statement.ledger.share', {
        total: formatMoney(s.amount_cents),
        date: shortDate(s.occurred_on),
      }),
      occurredOn: s.occurred_on,
      cents: s.share_cents,
    })),
    ...incomes.map((entry) => entryItem(entry, t('people.statement.ledger.received'))),
  ]);
}

/** O que eu pago a ela: a minha parte no que ela pagou e as despesas que são para ela. */
function iPayItems({ paid_by_person, expenses }: Detail, name: string): LedgerItem[] {
  return byDate([
    ...paid_by_person
      .filter((p) => p.my_amount_cents !== 0)
      .map((p) => ({
        id: p.transaction_id,
        description: p.description,
        origin: t('people.statement.ledger.paidByPerson', {
          total: formatMoney(p.amount_cents),
          name,
          date: shortDate(p.occurred_on),
        }),
        occurredOn: p.occurred_on,
        cents: p.my_amount_cents,
      })),
    ...expenses.map((entry) => entryItem(entry, t('people.statement.ledger.paid'))),
  ]);
}

interface LedgerSideProps {
  title: string;
  empty: string;
  items: LedgerItem[];
  transactionHref: (id: string) => string;
}

function LedgerSide({ title, empty, items, transactionHref }: LedgerSideProps) {
  const titleId = useId();
  return (
    <section className={classes.side}>
      <Title order={3} size="h5" id={titleId}>
        {title}
      </Title>
      {items.length === 0 ? (
        <p className={classes.sideEmpty}>{empty}</p>
      ) : (
        <>
          <ul className={classes.items} aria-labelledby={titleId}>
            {items.map((item) => (
              <li key={item.id}>
                <span className={classes.item}>
                  <Anchor component={Link} to={transactionHref(item.id)} inherit>
                    {item.description}
                  </Anchor>{' '}
                  {item.installment && (
                    <span className={classes.installment}>
                      <VisuallyHidden>
                        {t('people.statement.ledger.installmentPrefix')}{' '}
                      </VisuallyHidden>
                      {item.installment}
                    </span>
                  )}{' '}
                  <span className={classes.origin}>{item.origin}</span>
                </span>{' '}
                <MoneyText cents={item.cents} />
              </li>
            ))}
          </ul>
          <p className={classes.sideTotal}>
            <span>{t('people.statement.ledger.total')}</span>{' '}
            <MoneyText cents={items.reduce((sum, item) => sum + item.cents, 0)} />
          </p>
        </>
      )}
    </section>
  );
}

export interface PersonLedgerProps {
  person: PersonBalances['person'];
  detail: Detail;
  /** Link que abre a edição do lançamento sem sair do extrato. */
  transactionHref: (id: string) => string;
}

/**
 * Tudo o que a pessoa me paga e tudo o que eu pago a ela no ciclo (FE-127), lado a lado no
 * computador e um abaixo do outro no celular. Os totais são os mesmos valores da linha do ciclo.
 */
export function PersonLedger({ person, detail, transactionHref }: PersonLedgerProps) {
  const theyPay = theyPayItems(detail);
  const iPay = iPayItems(detail, person.name);
  if (theyPay.length === 0 && iPay.length === 0) return null;
  return (
    <div className={classes.ledger}>
      <LedgerSide
        title={t('people.statement.ledger.theyPay', { name: person.name })}
        empty={t('people.statement.ledger.theyPayNothing')}
        items={theyPay}
        transactionHref={transactionHref}
      />
      <LedgerSide
        title={t('people.statement.ledger.iPay', { name: person.name })}
        empty={t('people.statement.ledger.iPayNothing')}
        items={iPay}
        transactionHref={transactionHref}
      />
    </div>
  );
}

export interface PersonCycleSummaryProps {
  person: PersonBalances['person'];
  cycle: PersonBalances['cycles'][number];
  linked: LinkedCycles;
}

/**
 * O fim do extrato do ciclo (FE-127): a conta dos dois lados, parcela por parcela, e quem deve a quem
 * no final. O previsto do ciclo anterior fica fora da soma, porque ainda pode mudar.
 */
export function PersonCycleSummary({ person, cycle, linked }: PersonCycleSummaryProps) {
  const direction = balanceDirection(cycle.balance_cents);
  const lines = balanceLines(cycle);
  const forecast = lines.find((line) => line.kind === 'forecast');
  return (
    <section>
      <Title order={3} size="h5" mb="xs">
        {t('people.statement.summary.title', { name: person.name })}
      </Title>
      <dl className={classes.reckoning}>
        {lines
          .filter((line) => line.kind !== 'forecast')
          .map(({ kind, cents }) => (
            <div key={kind}>
              <dt>{balanceLineLabel(kind, person.name, linked)}</dt>
              <dd>{formatMoney(cents)}</dd>
            </div>
          ))}
        <div className={classes.result} data-direction={direction}>
          <dt>{t(`people.statement.summary.${direction}`, { name: person.name })}</dt>
          <dd>{absMoney(cycle.balance_cents)}</dd>
        </div>
        {forecast && (
          <div className={classes.forecast}>
            <dt>
              {balanceLineLabel('forecast', person.name, linked)},{' '}
              {t('people.balanceLines.canChange')}
            </dt>
            <dd>{formatMoney(forecast.cents)}</dd>
          </div>
        )}
      </dl>
    </section>
  );
}
