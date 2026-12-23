import { t } from '@/i18n/pt-BR';
import { addMonths } from '@/lib/dates';
import { formatMoney } from '@/lib/money';

/**
 * Contas do diálogo de compra parcelada (FE-061), as mesmas do backend (BE-081, BE-130 e
 * `installment_status`). Servem só para mostrar o resumo antes de salvar: quem grava é o servidor.
 */

/** Valores do plano. A primeira nula é igual às outras (ou o plano é de antes do BE-130). */
export interface PlanAmounts {
  installment_amount_cents: number;
  first_installment_amount_cents?: number | null;
}

/** Valor da parcela `n` (a partir de 1). Fora do intervalo (`null`), o das parcelas comuns. */
export const amountOf = (plan: PlanAmounts, n: number | null): number =>
  n === 1
    ? (plan.first_installment_amount_cents ?? plan.installment_amount_cents)
    : plan.installment_amount_cents;

/** Soma das `count` parcelas. */
export const sumOf = (plan: PlanAmounts, count: number): number =>
  amountOf(plan, 1) + (count - 1) * plan.installment_amount_cents;

const withFirst = (amount: number, first: number): PlanAmounts => ({
  installment_amount_cents: amount,
  first_installment_amount_cents: first === amount ? null : first,
});

/**
 * Divide o total (BE-130): cada parcela leva `total ÷ count` para baixo e a primeira leva também a
 * diferença. R$ 100,00 em 3x = 33,34 + 33,33 + 33,33. `null` se não dá 1 centavo por parcela.
 */
export function splitTotal(total: number, count: number): PlanAmounts | null {
  if (total < count) return null;
  const amount = Math.floor(total / count);
  return withFirst(amount, total - amount * (count - 1));
}

export type ResolvedAmounts =
  | { ok: true; amounts: PlanAmounts }
  | { ok: false; issue: 'total_too_small' }
  | {
      ok: false;
      issue: 'installments_do_not_match_total';
      /** Os valores mais próximos que somam o total. */
      suggestion: { first_installment_amount_cents: number; installment_amount_cents: number };
    };

/**
 * Total com a primeira informada: as outras dividem o resto em partes iguais. Se não der, devolve
 * a mesma sugestão da API. Sem a primeira, é o `splitTotal`.
 */
export function resolveTotal(total: number, count: number, first: number | null): ResolvedAmounts {
  const split = splitTotal(total, count);
  if (!split) return { ok: false, issue: 'total_too_small' };
  if (first === null || count === 1) return { ok: true, amounts: split };
  const rest = count - 1;
  const amount = Math.floor((total - first) / rest);
  if (amount >= 1 && first + amount * rest === total) {
    return { ok: true, amounts: withFirst(amount, first) };
  }
  const near = Math.min(
    Math.max(1, Math.round((total - first) / rest)),
    Math.floor((total - 1) / rest),
  );
  return {
    ok: false,
    issue: 'installments_do_not_match_total',
    suggestion: {
      first_installment_amount_cents: total - near * rest,
      installment_amount_cents: near,
    },
  };
}

/** Parcela informada, com ou sem a primeira diferente. */
export const fromInstallment = (amount: number, count: number, first: number | null): PlanAmounts =>
  withFirst(amount, count === 1 ? amount : (first ?? amount));

/** "3x de R$ 40,00", ou "1ª de R$ 33,34 + 2 de R$ 33,33" quando a primeira é diferente. */
export function amountsText(plan: PlanAmounts, count: number): string {
  const first = amountOf(plan, 1);
  if (first === plan.installment_amount_cents || count === 1) {
    return t('installments.amounts.equal', { count, amount: formatMoney(first) });
  }
  return t('installments.amounts.firstDiffers', {
    first: formatMoney(first),
    rest: count - 1,
    amount: formatMoney(plan.installment_amount_cents),
  });
}

/** Mês da 1ª parcela de uma compra antiga: "na 6ª em dez/26" → jul/26. */
export function firstMonthFrom(currentReferenceMonth: string, currentInstallment: number): string {
  return addMonths(currentReferenceMonth, -(currentInstallment - 1));
}

/** Mês da última parcela. */
export function lastMonthOf(firstReferenceMonth: string, count: number): string {
  return addMonths(firstReferenceMonth, count - 1);
}

export interface PlanSummaryData {
  /** Parcela em `referenceMonth`. */
  current: number;
  count: number;
  referenceMonth: string;
  lastMonth: string;
  /** Parcelas depois da atual. */
  remaining: number;
  /** A soma das parcelas depois da atual, que não entra (igual a `outstanding_cents`). */
  outstandingCents: number;
}

/**
 * Resumo do plano visto de `referenceMonth`, na parcela `current`. A primeira parcela, a única que
 * pode ter outro valor, nunca está entre as que faltam: a atual é ela ou uma depois dela.
 */
export function planSummary(args: {
  amounts: PlanAmounts;
  count: number;
  firstMonth: string;
  current: number;
  referenceMonth: string;
}): PlanSummaryData {
  const remaining = Math.max(0, args.count - args.current);
  return {
    current: args.current,
    count: args.count,
    referenceMonth: args.referenceMonth,
    lastMonth: lastMonthOf(args.firstMonth, args.count),
    remaining,
    outstandingCents: remaining * args.amounts.installment_amount_cents,
  };
}
