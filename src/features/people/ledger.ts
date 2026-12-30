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
  /** A parte de uma compra, a data ou se já foi pago. Falta quando não há nada a dizer (D-053). */
  origin?: string;
  /** Prestação ou recorrente: vem antes do resto. */
  fixed: boolean;
  occurredOn: string;
  cents: number;
}

export interface LedgerWords {
  /** O que a pessoa me paga e já pagou. */
  received: string;
  /** O que eu pago à pessoa e já paguei. */
  paid: string;
  /** A minha parte numa compra que ela pagou. */
  myShare: (total: string) => string;
  /** Uma compra que ela pagou e é toda minha. */
  paidInFull: string;
}

const shortDate = (date: string) => formatDate(date).slice(0, 5);

/** Prestação ou recorrente (D-053). */
export const isFixed = (item: { installment_number: number | null; is_recurring: boolean }) =>
  item.is_recurring || item.installment_number !== null;

/** Prestações e recorrentes primeiro; em cada grupo, por data. */
const inOrder = (items: LedgerItem[]) =>
  items.sort(
    (a, b) => Number(b.fixed) - Number(a.fixed) || a.occurredOn.localeCompare(b.occurredOn),
  );

/**
 * "Parte de R$ 80,00, 05/12". A data de prestação e de recorrente é o vencimento ou o início do ciclo,
 * posta pelo sistema, então fica de fora (D-053).
 */
export const originText = (what: string | null, date: string | null, fixed: boolean) =>
  [what, fixed || !date ? null : shortDate(date)].filter(Boolean).join(', ') || undefined;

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
  const fixed = isFixed(entry);
  return {
    id: entry.transaction_id,
    description: entry.description,
    ...installmentOf(entry),
    origin: entry.is_settled ? settledLabel : originText(null, entry.occurred_on, fixed),
    fixed,
    occurredOn: entry.occurred_on,
    cents: entry.amount_cents,
  };
}

/** O que ela me paga: as partes dela nas minhas compras e as receitas que vêm dela. */
export function theyPayItems(
  { shares, incomes }: LedgerDetail,
  { received }: LedgerWords,
): LedgerItem[] {
  return inOrder([
    ...shares.map((s) => ({
      id: s.transaction_id,
      description: s.description,
      ...installmentOf(s),
      origin: originText(
        // A parte que é o valor inteiro não é parte de nada.
        s.share_cents === s.amount_cents
          ? null
          : t('people.statement.ledger.share', { total: formatMoney(s.amount_cents) }),
        s.occurred_on,
        isFixed(s),
      ),
      fixed: isFixed(s),
      occurredOn: s.occurred_on,
      cents: s.share_cents,
    })),
    ...incomes.map((entry) => entryItem(entry, received)),
  ]);
}

/** O que eu pago a ela: a minha parte no que ela pagou e as despesas que são para ela. */
export function iPayItems(
  { paid_by_person, expenses }: LedgerDetail,
  { paid, myShare, paidInFull }: LedgerWords,
): LedgerItem[] {
  return inOrder([
    ...paid_by_person
      .filter((p) => p.my_amount_cents !== 0)
      .map((p) => ({
        id: p.transaction_id,
        description: p.description,
        origin: originText(
          p.my_amount_cents === p.amount_cents ? paidInFull : myShare(formatMoney(p.amount_cents)),
          p.occurred_on,
          false,
        ),
        // O que a pessoa pagou nunca é prestação nem recorrente.
        fixed: false,
        occurredOn: p.occurred_on,
        cents: p.my_amount_cents,
      })),
    ...expenses.map((entry) => entryItem(entry, paid)),
  ]);
}
