import { z } from '@/lib/zod';
import { t } from '@/i18n/pt-BR';
import type { Transaction, UpdateTransactionBody } from './types';

/**
 * Corpo de `POST {ws}/transactions` (BE-071), só a forma. As regras de negócio (`422`) ficam no
 * servidor. O formulário de FE-051 parte deste schema, e os mocks (FE-007) validam com ele.
 */

const isoDate = z.iso.date(t('validation.date'));
const id = z.uuid(t('validation.invalid'));
/** |valor| ≤ 10¹¹ centavos (BE-071). */
const MAX_CENTS = 100_000_000_000;

const cents = z
  .number(t('validation.amount'))
  .int(t('validation.integerCents'))
  .refine((v) => Math.abs(v) <= MAX_CENTS, t('validation.amountTooBig'));

export const transactionShareSchema = z.strictObject({
  person_id: id,
  amount_cents: cents,
});

/**
 * Estrito: `installment_plan_id`, `installment_number` e `recurring_template_id` não são aceitos
 * (parcelas nascem do plano e recorrentes do ciclo).
 */
export const createTransactionSchema = z.strictObject({
  id: id.optional(),
  type: z.enum(['expense', 'income']),
  description: z
    .string()
    .trim()
    .min(1, t('validation.description'))
    .max(140, t('validation.description')),
  amount_cents: cents.refine((v) => v !== 0, t('validation.amount')),
  occurred_on: isoDate,
  cycle_id: id.optional(),
  account_id: id.nullable().optional(),
  category_id: id.nullable().optional(),
  due_date: isoDate.nullable().optional(),
  settled: z.boolean().optional(),
  counterparty_person_id: id.nullable().optional(),
  paid_by_person_id: id.nullable().optional(),
  split_rule_id: id.nullable().optional(),
  shares: z.array(transactionShareSchema).optional(),
  notes: z.string().max(1000, t('validation.notes')).nullable().optional(),
});
export type CreateTransactionBody = z.infer<typeof createTransactionSchema>;

/**
 * Formulário do lançamento (FE-051). A divisão fica fora (é o estado do `SplitEditor`) e entra no
 * corpo por `toCreateTransactionBody`.
 */
export const transactionFormSchema = z.object({
  type: z.enum(['expense', 'income']),
  occurred_on: isoDate,
  account_id: z.string().nullable(),
  description: z
    .string()
    .trim()
    .min(1, t('validation.description'))
    .max(140, t('validation.description')),
  category_id: z.string().nullable(),
  amount_cents: z
    .number()
    .nullable()
    .refine((v) => v !== null && v !== 0, t('validation.amount'))
    .refine((v) => v === null || Math.abs(v) <= MAX_CENTS, t('validation.amountTooBig')),
  /** "É estorno": a despesa sai negativa. */
  refund: z.boolean(),
  cycle_id: z.string().min(1, t('transactions.form.cycleRequired')),
  due_date: z.union([isoDate, z.literal('')]),
  /** Novo: começa não pago (D-060). `null`, só na edição: não mexe no pagamento. */
  settled: z.boolean().nullable(),
  /** Quem me paga a receita ou recebe a despesa (FE-127). No cartão, quem recebe é a fatura. */
  counterparty_person_id: z.string().nullable(),
  /** Quem pagou a despesa (FE-081); `null` = eu. A conta escolhida fica guardada, mas não vai. */
  paid_by_person_id: z.string().nullable(),
  notes: z.string().max(1000, t('validation.notes')),
});
export type TransactionFormValues = z.input<typeof transactionFormSchema>;

/** Quem pagou, quando não fui eu: só existe em despesa. */
export const payerOf = (values: Pick<TransactionFormValues, 'type' | 'paid_by_person_id'>) =>
  values.type === 'expense' ? values.paid_by_person_id : null;

/** O corpo do `POST` a partir do formulário e da divisão já convertida (`toSplitBody`). */
export function toCreateTransactionBody(
  values: TransactionFormValues,
  split: { split_rule_id?: string | null; shares?: { person_id: string; amount_cents: number }[] },
  { id, isCard }: { id: string; isCard: boolean },
): CreateTransactionBody {
  const amount = Math.abs(values.amount_cents ?? 0);
  const income = values.type === 'income';
  const payer = payerOf(values);
  return {
    id,
    type: values.type,
    occurred_on: values.occurred_on,
    ...(payer ? { paid_by_person_id: payer } : { account_id: values.account_id }),
    description: values.description.trim(),
    category_id: values.category_id,
    amount_cents: !income && values.refund ? -amount : (values.amount_cents ?? 0),
    cycle_id: values.cycle_id,
    ...(values.due_date ? { due_date: values.due_date } : {}),
    // Sempre por extenso: sem ele, o servidor grava como pago o que não tem vencimento (D-060).
    ...(!isCard && !payer ? { settled: values.settled ?? false } : {}),
    ...(!isCard && !payer && values.counterparty_person_id
      ? { counterparty_person_id: values.counterparty_person_id }
      : {}),
    ...(values.notes.trim() ? { notes: values.notes.trim() } : {}),
    ...(income ? {} : split),
  };
}

/** O mesmo lançamento no formato do `PATCH`, com o que ficou vazio dito por extenso (FE-157). */
export function toFullUpdateBody(created: CreateTransactionBody): UpdateTransactionBody {
  const body = { ...created };
  delete body.id;
  return {
    ...body,
    account_id: body.account_id ?? null,
    category_id: body.category_id ?? null,
    due_date: body.due_date ?? null,
    counterparty_person_id: body.counterparty_person_id ?? null,
    paid_by_person_id: body.paid_by_person_id ?? null,
    notes: body.notes ?? null,
    ...(body.split_rule_id
      ? { split_rule_id: body.split_rule_id }
      : { split_rule_id: null, shares: body.shares ?? [] }),
  };
}

/** Valores do formulário a partir de um lançamento que espera na fila (FE-157). */
export function formValuesFromBody(body: CreateTransactionBody): TransactionFormValues {
  return {
    type: body.type,
    occurred_on: body.occurred_on,
    account_id: body.account_id ?? null,
    description: body.description,
    category_id: body.category_id ?? null,
    amount_cents: Math.abs(body.amount_cents),
    refund: body.amount_cents < 0,
    cycle_id: body.cycle_id ?? '',
    due_date: body.due_date ?? '',
    settled: body.settled ?? false,
    counterparty_person_id: body.counterparty_person_id ?? null,
    paid_by_person_id: body.paid_by_person_id ?? null,
    notes: body.notes ?? '',
  };
}

/** Valores do formulário a partir de um lançamento existente (edição, FE-053). */
export function formValuesFrom(tx: Transaction): TransactionFormValues {
  return {
    type: tx.type,
    occurred_on: tx.occurred_on,
    account_id: tx.account_id,
    description: tx.description,
    category_id: tx.category_id,
    amount_cents: Math.abs(tx.amount_cents),
    refund: tx.amount_cents < 0,
    cycle_id: tx.cycle_id,
    due_date: tx.due_date ?? '',
    settled: null,
    counterparty_person_id: tx.counterparty_person_id,
    paid_by_person_id: tx.paid_by_person_id,
    notes: tx.notes ?? '',
  };
}

type SplitPart = {
  split_rule_id?: string | null;
  shares?: { person_id: string; amount_cents: number }[];
};

/** Os campos como o `PATCH` os entende (vazio vira `null`). */
function patchFields(values: TransactionFormValues) {
  const amount = Math.abs(values.amount_cents ?? 0);
  return {
    type: values.type,
    occurred_on: values.occurred_on,
    account_id: payerOf(values) ? null : values.account_id,
    paid_by_person_id: payerOf(values),
    description: values.description.trim(),
    category_id: values.category_id,
    amount_cents: values.type === 'expense' && values.refund ? -amount : amount,
    cycle_id: values.cycle_id,
    due_date: values.due_date || null,
    counterparty_person_id: payerOf(values) ? null : values.counterparty_person_id,
    notes: values.notes.trim() || null,
  };
}

/**
 * Corpo do `PATCH {ws}/transactions/{id}` (BE-073) só com o que mudou. Parcela: só `occurred_on`
 * e `notes` (o resto é do parcelamento, `422 managed_by_installment_plan`). A divisão vai quando
 * mudou, ou como "Só meu" quando o lançamento vira receita.
 */
export function toUpdateTransactionBody(
  values: TransactionFormValues,
  initial: TransactionFormValues,
  split: { now: SplitPart; before: SplitPart },
  { isCard, installment }: { isCard: boolean; installment: boolean },
): UpdateTransactionBody {
  const now = patchFields(values);
  const before = patchFields(initial);
  const body: UpdateTransactionBody = {};
  const keys = installment
    ? (['occurred_on', 'notes'] as const)
    : (Object.keys(now) as (keyof typeof now)[]);
  for (const key of keys) {
    if (now[key] !== before[key]) Object.assign(body, { [key]: now[key] });
  }
  if (installment) return body;
  if (!isCard && !payerOf(values) && values.settled !== null) body.settled = values.settled;
  if (values.type === 'income') {
    if (
      initial.type === 'expense' &&
      JSON.stringify(split.before) !== JSON.stringify({ split_rule_id: null, shares: [] })
    ) {
      Object.assign(body, { split_rule_id: null, shares: [] });
    }
  } else if (JSON.stringify(split.now) !== JSON.stringify(split.before)) {
    Object.assign(body, split.now);
  }
  return body;
}
