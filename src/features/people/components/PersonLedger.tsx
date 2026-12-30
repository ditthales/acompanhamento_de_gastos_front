import { Anchor, Title, VisuallyHidden } from '@mantine/core';
import { useId } from 'react';
import { Link } from 'react-router';
import { MoneyText } from '@/components/MoneyText';
import type { PersonBalances } from '@/features/settlements/types';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import {
  absMoney,
  agreementText,
  balanceDirection,
  cycleAgreement,
  cycleAmount,
  cycleLineLabel,
  cycleLines,
  type LinkedCycles,
} from '../balance';
import {
  iPayItems,
  sumItems,
  theyPayItems,
  type LedgerDetail,
  type LedgerItem,
  type LedgerWords,
} from '../ledger';
import classes from './CycleBalance.module.css';

/** Na tela, quem lê sou eu: "Sua parte de…", "Recebido". */
const screenWords = (name: string): LedgerWords => ({
  received: t('people.statement.ledger.received'),
  paid: t('people.statement.ledger.paid'),
  myShare: (total) => t('people.statement.ledger.paidByPerson', { total, name }),
  paidInFull: t('people.statement.ledger.paidInFull', { name }),
});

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
                  {item.origin && <span className={classes.origin}>{item.origin}</span>}
                </span>{' '}
                <MoneyText cents={item.cents} />
              </li>
            ))}
          </ul>
          <p className={classes.sideTotal}>
            <span>{t('people.statement.ledger.total')}</span> <MoneyText cents={sumItems(items)} />
          </p>
        </>
      )}
    </section>
  );
}

export interface PersonLedgerProps {
  person: PersonBalances['person'];
  detail: LedgerDetail;
  /** Link que abre a edição do lançamento sem sair do extrato. */
  transactionHref: (id: string) => string;
}

/**
 * Tudo o que a pessoa me paga e tudo o que eu pago a ela no ciclo (FE-127), lado a lado no
 * computador e um abaixo do outro no celular. Os totais são os mesmos valores da linha do ciclo.
 */
export function PersonLedger({ person, detail, transactionHref }: PersonLedgerProps) {
  const words = screenWords(person.name);
  const theyPay = theyPayItems(detail, words);
  const iPay = iPayItems(detail, words);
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
 * no final. O que veio de antes entra na soma, e o que passa do combinado sai dela (FE-163).
 */
export function PersonCycleSummary({ person, cycle, linked }: PersonCycleSummaryProps) {
  const amount = cycleAmount(cycle);
  const direction = balanceDirection(amount);
  const agreement = cycleAgreement(cycle);
  return (
    <section>
      <Title order={3} size="h5" mb="xs">
        {t('people.statement.summary.title', { name: person.name })}
      </Title>
      <dl className={classes.reckoning}>
        {cycleLines(cycle).map(({ kind, cents }) => (
          <div key={kind} className={kind === 'forecast' ? classes.forecast : undefined}>
            <dt>
              {cycleLineLabel(kind, person.name, linked)}
              {kind === 'forecast' && `, ${t('people.balanceLines.canChange')}`}
            </dt>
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
          <dt>{t(`people.statement.summary.${direction}`, { name: person.name })}</dt>
          <dd>{absMoney(amount)}</dd>
        </div>
      </dl>
    </section>
  );
}
