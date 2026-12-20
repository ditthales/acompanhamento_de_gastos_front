import { z } from 'zod';
import { t } from '@/i18n/pt-BR';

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
  /** `null`: o servidor decide (sem vencimento nasce pago; com vencimento, pendente). */
  settled: z.boolean().nullable(),
  counterparty_person_id: z.string().nullable(),
  notes: z.string().max(1000, t('validation.notes')),
});
export type TransactionFormValues = z.input<typeof transactionFormSchema>;

/** O corpo do `POST` a partir do formulário e da divisão já convertida (`toSplitBody`). */
export function toCreateTransactionBody(
  values: TransactionFormValues,
  split: { split_rule_id?: string | null; shares?: { person_id: string; amount_cents: number }[] },
  { id, isCard }: { id: string; isCard: boolean },
): CreateTransactionBody {
  const amount = Math.abs(values.amount_cents ?? 0);
  const income = values.type === 'income';
  return {
    id,
    type: values.type,
    occurred_on: values.occurred_on,
    account_id: values.account_id,
    description: values.description.trim(),
    category_id: values.category_id,
    amount_cents: !income && values.refund ? -amount : (values.amount_cents ?? 0),
    cycle_id: values.cycle_id,
    ...(values.due_date ? { due_date: values.due_date } : {}),
    ...(!isCard && values.settled !== null ? { settled: values.settled } : {}),
    ...(income && values.counterparty_person_id
      ? { counterparty_person_id: values.counterparty_person_id }
      : {}),
    ...(values.notes.trim() ? { notes: values.notes.trim() } : {}),
    ...(income ? {} : split),
  };
}
