import { z } from '@/lib/zod';
import { t } from '@/i18n/pt-BR';
import type { PrepaidCard } from './types';

const HEX = /^#[0-9a-fA-F]{6}$/;

const day = z
  .number(t('validation.day'))
  .int(t('validation.day'))
  .min(1, t('validation.day'))
  .max(31, t('validation.day'));

const fields = {
  name: z.string().trim().min(1, t('validation.name80')).max(80, t('validation.name80')),
  color: z.string().regex(HEX, t('validation.color')).nullable().optional(),
  topup_cents: z.number().int().positive().nullable().optional(),
  topup_day: day.nullable().optional(),
};

/** Corpo de `POST {ws}/prepaid-cards` (BE-204): a recarga vem com valor e dia, ou sem nenhum. */
export const createPrepaidCardSchema = z
  .strictObject({
    id: z.uuid().optional(),
    ...fields,
    balance_cents: z.number().int().optional(),
  })
  .refine((c) => (c.topup_cents == null) === (c.topup_day == null), { path: ['topup_day'] });
export type CreatePrepaidCardBody = z.infer<typeof createPrepaidCardSchema>;

/** Corpo de `PATCH {ws}/prepaid-cards/{id}` (BE-204): só o que muda; `archived: false` restaura. */
export const updatePrepaidCardSchema = z.strictObject({
  ...fields,
  name: fields.name.optional(),
  archived: z.literal(false).optional(),
});
export type UpdatePrepaidCardBody = z.infer<typeof updatePrepaidCardSchema>;

/** Formulário do cartão (FE-165). Cor e dia vazios são `''`; vão como `null`. */
export const prepaidFormSchema = z
  .object({
    name: fields.name,
    color: z
      .string()
      .trim()
      .refine((v) => v === '' || HEX.test(v), t('validation.color')),
    balance_cents: z.number().int().nonnegative().nullable(),
    topup_cents: z.number().int().positive(t('validation.movementAmount')).nullable(),
    topup_day: z.union([z.literal(''), day], t('validation.day')),
  })
  .superRefine((v, ctx) => {
    if (v.topup_cents === null && v.topup_day !== '') {
      ctx.addIssue({ code: 'custom', path: ['topup_cents'], message: t('validation.topupAmount') });
    }
    if (v.topup_cents !== null && v.topup_day === '') {
      ctx.addIssue({ code: 'custom', path: ['topup_day'], message: t('validation.topupDay') });
    }
  });
export type PrepaidFormValues = z.input<typeof prepaidFormSchema>;
export type PrepaidFormData = z.output<typeof prepaidFormSchema>;

export function prepaidFormDefaults(card?: PrepaidCard | null): PrepaidFormValues {
  return {
    name: card?.name ?? '',
    color: card?.color?.toUpperCase() ?? '',
    balance_cents: null,
    topup_cents: card?.topup_cents ?? null,
    topup_day: card?.topup_day ?? '',
  };
}

/** Formulário → campos da API que valem ao criar e ao editar. */
export function toPrepaidFields(v: PrepaidFormData) {
  return {
    name: v.name,
    color: v.color ? v.color.toUpperCase() : null,
    topup_cents: v.topup_cents,
    topup_day: v.topup_day === '' ? null : v.topup_day,
  } satisfies CreatePrepaidCardBody;
}

/** Corpo do `PATCH`: só o que mudou. Vazio: nada a salvar. */
export function prepaidChanges(card: PrepaidCard, v: PrepaidFormData): UpdatePrepaidCardBody {
  const next = toPrepaidFields(v);
  const current = { ...card, color: card.color?.toUpperCase() ?? null };
  return Object.fromEntries(
    Object.entries(next).filter(([key, value]) => value !== current[key as keyof typeof next]),
  );
}

const movementFields = {
  /** Sempre positivo: o sinal vem do tipo. */
  amount_cents: z.number().int().positive(),
  occurred_on: z.iso.date().optional(),
  description: z.string().trim().max(200, t('validation.description200')).nullable().optional(),
};

/** Corpo de `POST {ws}/prepaid-cards/{id}/movements` (BE-204). */
export const createPrepaidMovementSchema = z.strictObject({
  id: z.uuid().optional(),
  kind: z.enum(['spend', 'topup']),
  ...movementFields,
});
export type CreatePrepaidMovementBody = z.infer<typeof createPrepaidMovementSchema>;

/** Corpo de `PATCH {ws}/prepaid-movements/{id}` (BE-204). */
export const updatePrepaidMovementSchema = z.strictObject(movementFields).partial();
export type UpdatePrepaidMovementBody = z.infer<typeof updatePrepaidMovementSchema>;

/** Corpo de `PUT {ws}/prepaid-cards/{id}/balance` (BE-204). */
export const putPrepaidBalanceSchema = z.strictObject({ balance_cents: z.number().int() });

/** Formulário de gasto e recarga (FE-166). O saldo é o de hoje, então a data vai só até hoje. */
export const prepaidMovementFormSchema = (today: string) =>
  z.object({
    amount_cents: z
      .number()
      .int()
      .nullable()
      .refine((v) => v !== null && v > 0, t('validation.movementAmount')),
    occurred_on: z.iso
      .date(t('validation.goalDate'))
      .refine((v) => v <= today, t('prepaid.errors.futureDate')),
    description: z.string().trim().max(200, t('validation.description200')),
  });
export type PrepaidMovementFormValues = z.infer<ReturnType<typeof prepaidMovementFormSchema>>;

/** Corpo de `PUT {ws}/prepaid-cards/{id}/shares/{personId}` (BE-205). */
export const putPrepaidShareSchema = z.strictObject({ show_movements: z.boolean() });
export type PutPrepaidShareBody = z.infer<typeof putPrepaidShareSchema>;
