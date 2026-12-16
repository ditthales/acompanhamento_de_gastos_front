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
