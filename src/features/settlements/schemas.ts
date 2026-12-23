import { z } from '@/lib/zod';
import { t } from '@/i18n/pt-BR';

/**
 * Acertos (FE-071): o corpo da API (`POST`, BE-101), que os mocks usam para validar, e o
 * formulário do diálogo, que vira esse corpo.
 */

const isoDate = z.iso.date(t('validation.date'));
const id = z.uuid(t('validation.invalid'));
/** |valor| ≤ 10¹¹ centavos, como nos lançamentos. */
export const MAX_CENTS = 100_000_000_000;

/** Corpo de `POST {ws}/settlements`: `amount_cents` ou `settle_balance`, nunca os dois. */
export const createSettlementSchema = z
  .strictObject({
    id: id.optional(),
    person_id: id,
    cycle_id: id,
    amount_cents: z
      .number()
      .int(t('validation.integerCents'))
      .refine((v) => v !== 0, t('validation.amount'))
      .refine((v) => Math.abs(v) <= MAX_CENTS, t('validation.amountTooBig'))
      .optional(),
    settle_balance: z.literal(true).optional(),
    settled_on: isoDate.optional(),
    account_id: id.nullable().optional(),
    notes: z.string().max(500, t('validation.notes500')).nullable().optional(),
  })
  .refine((s) => (s.amount_cents !== undefined) !== (s.settle_balance !== undefined), {
    path: ['amount_cents'],
    message: t('validation.amount'),
  });
export type CreateSettlementBody = z.input<typeof createSettlementSchema>;

/** Corpo de `PUT {ws}/cycles/{id}/people/{personId}/agreement` (BE-114). 0: não paga nada no ciclo. */
export const putAgreementSchema = z.strictObject({
  amount_cents: z
    .number()
    .int(t('validation.integerCents'))
    .min(0, t('validation.invalid'))
    .max(MAX_CENTS, t('validation.amountTooBig')),
});
export type PutAgreementBody = z.input<typeof putAgreementSchema>;

/** `received`: a pessoa me pagou (valor positivo). `paid`: eu paguei a ela (negativo). */
export type SettlementDirection = 'received' | 'paid';

export const settlementFormSchema = z.object({
  person_id: z.string().min(1, t('settlements.form.personRequired')),
  cycle_id: z.string().min(1, t('settlements.form.cycleRequired')),
  amount_cents: z
    .number()
    .nullable()
    .refine((v) => v !== null && v !== 0, t('validation.amount'))
    .refine((v) => v === null || Math.abs(v) <= MAX_CENTS, t('validation.amountTooBig')),
  settled_on: isoDate,
  account_id: z.string().nullable(),
  notes: z.string().trim().max(500, t('validation.notes500')),
});
export type SettlementFormValues = z.input<typeof settlementFormSchema>;

/** Valor com o sinal da API: "Paguei a" sai negativo. */
export const signedAmount = (cents: number, direction: SettlementDirection) =>
  direction === 'paid' ? -Math.abs(cents) : Math.abs(cents);

/**
 * O corpo do `POST`. Com `direction` nula é o atalho "Recebi tudo": o servidor usa o saldo da
 * pessoa no ciclo (`settle_balance`), e o valor digitado não vai.
 */
export function toCreateSettlementBody(
  values: SettlementFormValues,
  direction: SettlementDirection | null,
  draftId: string,
): CreateSettlementBody {
  const notes = values.notes.trim();
  return {
    id: draftId,
    person_id: values.person_id,
    cycle_id: values.cycle_id,
    ...(direction === null
      ? { settle_balance: true as const }
      : { amount_cents: signedAmount(values.amount_cents ?? 0, direction) }),
    settled_on: values.settled_on,
    account_id: values.account_id,
    ...(notes ? { notes } : {}),
  };
}
