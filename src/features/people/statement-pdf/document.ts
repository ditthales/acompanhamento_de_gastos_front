import type { PersonBalances } from '@/features/settlements/types';
import { t } from '@/i18n/pt-BR';
import { formatDate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import {
  absMoney,
  agreementText,
  balanceDirection,
  cycleAgreement,
  cycleAmount,
  cycleLineLabel,
  cycleLines,
  linkedCycles,
  type BalanceLineKind,
  type LinkedCycles,
} from '../balance';
import { iPayItems, sumItems, theyPayItems, type LedgerDetail, type LedgerItem } from '../ledger';

/**
 * O conteúdo do extrato em PDF (FE-137), sem nada de desenho. Quem lê é a outra pessoa (D-027): os
 * dois lados vão pelo nome, e as notas dos acertos e os nomes das contas ficam de fora.
 */
export interface StatementDocument {
  /** Título do arquivo e rodapé das páginas. */
  title: string;
  issued: string;
  /** "Mãe deve a Ana", ou "Ana e Mãe estão em dia" (aí sem valor). */
  headline: string;
  amount: string | null;
  /** O ciclo, quando o extrato é de um só. */
  scope: string | null;
  /** Quanto conta em cada ciclo, quando há mais de um lugar para o valor em destaque, que é a soma. */
  overview: StatementRow[];
  cycles: StatementCycle[];
}

export interface StatementRow {
  label: string;
  /** Segunda linha, em letra menor. */
  note?: string;
  amount: string;
}

export interface StatementSection {
  title: string;
  /** Título quando a seção passa para outra página. */
  continued: string;
  rows: StatementRow[];
  total: string | null;
}

export interface StatementCycle {
  label: string;
  sections: StatementSection[];
  /** A conta que dá o saldo; vazia quando seria uma linha igual ao resultado. */
  reckoning: StatementRow[];
  /** Quanto a pessoa combinou pagar: explica o resultado, sem ser parcela da conta (FE-163). */
  agreement: StatementRow | null;
  result: StatementRow;
}

export interface StatementInput {
  /** Resposta do extrato, com os ciclos que entram. */
  balances: PersonBalances;
  /** Itens de cada ciclo, por `cycle_id`. */
  details: Map<string, LedgerDetail>;
  /** O meu nome, como aparece nas divisões. */
  selfName: string;
  /** Hoje, no fuso do usuário. */
  today: string;
  /** Só este ciclo. */
  cycleId?: string;
}

/** O que a fonte do PDF desenha: letras latinas e pontuação. Emoji viraria um quadrado vazio. */
const NOT_DRAWABLE = /[^\u0020-\u007e\u00a0-\u024f\u1e00-\u1eff\u2013\u2014\u2018-\u201d\u2026]/gu;

function clean(text: string, fallback: string): string {
  const drawable = text.normalize('NFC').replace(/\s+/g, ' ').replace(NOT_DRAWABLE, '');
  return drawable.replace(/ {2,}/g, ' ').trim() || fallback;
}

/** Quem deve a quem, pelo sinal do saldo. */
function owes(cents: number, person: string, self: string): string {
  const direction = balanceDirection(cents);
  if (direction === 'settled') return t('people.statement.pdf.settled', { a: person, b: self });
  const [debtor, creditor] = direction === 'owes_me' ? [person, self] : [self, person];
  return t('people.statement.pdf.owes', { debtor, creditor });
}

function toSection(title: string, continued: string, items: LedgerItem[]): StatementSection | null {
  if (items.length === 0) return null;
  return {
    title,
    continued,
    rows: items.map((item) => {
      const description = clean(item.description, t('people.statement.pdf.itemFallback'));
      return {
        label: item.installment ? `${description}, ${item.installment}` : description,
        note: item.origin,
        amount: formatMoney(item.cents),
      };
    }),
    total: items.length > 1 ? formatMoney(sumItems(items)) : null,
  };
}

function toCycle(
  cycle: PersonBalances['cycles'][number],
  detail: LedgerDetail,
  linked: LinkedCycles,
  person: string,
  self: string,
): StatementCycle {
  const paid = t('people.statement.pdf.paid');
  const words = {
    received: paid,
    paid,
    myShare: (total: string) => t('people.statement.pdf.shareOfOther', { total, name: person }),
    paidInFull: t('people.statement.ledger.paidInFull', { name: person }),
  };
  const side = (payer: string, payee: string, items: LedgerItem[]) =>
    toSection(
      t('people.statement.pdf.pays', { payer, payee }),
      t('people.statement.pdf.paysContinued', { payer, payee }),
      items,
    );

  const settlements: StatementSection | null = detail.settlements.length
    ? {
        title: t('people.statement.pdf.settlements'),
        continued: t('people.statement.pdf.settlementsContinued'),
        rows: detail.settlements.map((s) => {
          const [payer, payee] = s.amount_cents > 0 ? [person, self] : [self, person];
          return {
            label: t('people.statement.pdf.settlement', { payer, payee }),
            note: formatDate(s.settled_on),
            amount: absMoney(s.amount_cents),
          };
        }),
        total: null,
      }
    : null;

  // A conta parte de quem deve, para o resultado sair positivo como na frase.
  const amount = cycleAmount(cycle);
  const agreement = cycleAgreement(cycle);
  const sign = amount < 0 ? -1 : 1;
  const names: Partial<Record<BalanceLineKind, string>> = {
    owed: t('people.statement.pdf.pays', { payer: person, payee: self }),
    iOwe: t('people.statement.pdf.pays', { payer: self, payee: person }),
    settled: t('people.statement.pdf.hasPaid', { payer: person }),
    paidByMe: t('people.statement.pdf.hasPaid', { payer: self }),
  };
  const label = (kind: BalanceLineKind) => {
    const line = names[kind] ?? cycleLineLabel(kind, person, linked);
    return kind === 'forecast' ? t('people.statement.pdf.canChange', { line }) : line;
  };
  const counted = cycleLines(cycle)
    .map(({ kind, cents }) => ({ kind, cents: cents * sign, label: label(kind) }))
    // O que aumenta a dívida primeiro, depois o que diminui (a ordem dentro de cada grupo fica).
    .sort((a, b) => Number(a.cents < 0) - Number(b.cents < 0));

  return {
    label: cycle.label,
    sections: [
      side(person, self, theyPayItems(detail, words)),
      side(self, person, iPayItems(detail, words)),
      settlements,
    ].filter((section) => section !== null),
    reckoning:
      // Uma linha só repetiria o resultado, a não ser que diga que o valor veio de antes.
      counted.length > 1 || counted.some(({ kind }) => kind === 'carriedIn' || kind === 'forecast')
        ? counted.map(({ label, cents }) => ({ label, amount: formatMoney(cents) }))
        : [],
    agreement: agreement && {
      label: t('people.statement.pdf.agreement'),
      note:
        agreement.missing === null
          ? undefined
          : t('people.agreement.missing', { amount: formatMoney(agreement.missing) }),
      amount: agreementText(agreement),
    },
    result: { label: owes(amount, person, self), amount: absMoney(amount) },
  };
}

export function statementDocument(input: StatementInput): StatementDocument {
  const { balances, details, today, cycleId } = input;
  const person = clean(balances.person.name, t('people.statement.pdf.personFallback'));
  const self = clean(input.selfName, t('people.you'));
  const cycles = balances.cycles.filter((c) => cycleId === undefined || c.cycle_id === cycleId);
  const only = cycleId === undefined ? undefined : cycles[0];
  // O total é a dívida inteira: o combinado adia, não perdoa.
  const cents = only ? cycleAmount(only) : balances.total_balance_cents;
  const rows = cycles.map((c) => ({
    label: c.label,
    note:
      cycleAmount(c) === 0
        ? t('people.statement.pdf.settledCycle')
        : owes(cycleAmount(c), person, self),
    amount: absMoney(cycleAmount(c)),
  }));
  // O que passa do combinado no último ciclo ainda não tem para onde ir.
  const last = cycles.find(
    (c) => c.deferred_cents !== 0 && !linkedCycles(balances.cycles, c.cycle_id).deferred,
  );
  if (last && !only) {
    rows.push({
      label: t('people.statement.pdf.afterLast', { cycle: last.label }),
      note: t('people.statement.pdf.afterLastNote'),
      amount: formatMoney(last.deferred_cents),
    });
  }

  return {
    title: t('people.statement.pdf.title', { a: person, b: self }),
    issued: t('people.statement.pdf.issued', { date: formatDate(today) }),
    headline: owes(cents, person, self),
    amount: cents === 0 ? null : absMoney(cents),
    scope: only ? t('people.statement.pdf.inCycle', { cycle: only.label }) : null,
    overview: rows.length > 1 ? rows : [],
    cycles: cycles.map((c) =>
      toCycle(
        c,
        details.get(c.cycle_id)!,
        // Com todos os ciclos à mão, dá para dizer de onde veio cada saldo mesmo no PDF de um só.
        linkedCycles(balances.cycles, c.cycle_id),
        person,
        self,
      ),
    ),
  };
}

/** `extrato-mae-dez-26-jan-27-2026-12-25.pdf`: só letras, números e hífens. */
export function statementFilename(document: { name: string; cycle?: string; today: string }) {
  const slug = (text: string) =>
    text
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  const parts = [document.name, document.cycle ?? '', document.today].map(slug).filter(Boolean);
  return `${[t('people.statement.pdf.filename'), ...parts].join('-')}.pdf`;
}
