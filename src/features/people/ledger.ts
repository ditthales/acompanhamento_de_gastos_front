import type { PersonBalances } from '@/features/settlements/types';
import { t } from '@/i18n/pt-BR';
import { formatDate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';

/**
 * Os dois lados da conta com uma pessoa num ciclo (FE-127), item a item: a mesma montagem na tela
 * (`PersonLedger`) e no PDF (FE-137), que só mudam as palavras de quem lê.
 */
export type LedgerDetail = NonNullable<PersonBalances['detail']>;
type Entry = LedgerDetail['incomes'][number];

export interface LedgerItem {
  id: string;
  description: string;
  /** "3 de 12", quando o item é uma parcela (FE-133). */
  installment?: string;
  /** De onde vem o valor: a parte de uma compra, o vencimento, ou se já foi pago. */
  origin: string;
  occurredOn: string;
  cents: number;
}

export interface LedgerWords {
  /** O que a pessoa me paga e já pagou. */
  received: string;
  /** O que eu pago à pessoa e já paguei. */
  paid: string;
  /** A minha parte numa compra que ela pagou. */
  myShare: (total: string, date: string) => string;
}

const shortDate = (date: string) => formatDate(date).slice(0, 5);

const byDate = (items: LedgerItem[]) =>
  items.sort((a, b) => a.occurredOn.localeCompare(b.occurredOn));

export const sumItems = (items: LedgerItem[]) => items.reduce((sum, item) => sum + item.cents, 0);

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
export function theyPayItems(
  { shares, incomes }: LedgerDetail,
  { received }: LedgerWords,
): LedgerItem[] {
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
    ...incomes.map((entry) => entryItem(entry, received)),
  ]);
}

/** O que eu pago a ela: a minha parte no que ela pagou e as despesas que são para ela. */
export function iPayItems(
  { paid_by_person, expenses }: LedgerDetail,
  { paid, myShare }: LedgerWords,
): LedgerItem[] {
  return byDate([
    ...paid_by_person
      .filter((p) => p.my_amount_cents !== 0)
      .map((p) => ({
        id: p.transaction_id,
        description: p.description,
        origin: myShare(formatMoney(p.amount_cents), shortDate(p.occurred_on)),
        occurredOn: p.occurred_on,
        cents: p.my_amount_cents,
      })),
    ...expenses.map((entry) => entryItem(entry, paid)),
  ]);
}
