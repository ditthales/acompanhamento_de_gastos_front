import { z } from 'zod';
import { t } from '@/i18n/pt-BR';

const HEX = /^#[0-9a-fA-F]{6}$/;

const fields = {
  name: z.string().trim().min(1, t('validation.goalName')).max(80, t('validation.goalName')),
  target_cents: z.number(t('validation.goalTarget')).int().positive(t('validation.goalTarget')),
  initial_balance_cents: z.number().int().nonnegative(),
  monthly_contribution_cents: z.number().int().nonnegative(),
  target_date: z.iso.date().nullable().optional(),
  color: z.string().regex(HEX, t('validation.color')).nullable().optional(),
  notes: z.string().trim().max(500, t('validation.goalNotes')).nullable().optional(),
};

/** Corpo de `POST {ws}/goals` (BE-124). */
export const createGoalSchema = z.strictObject({
  id: z.uuid().optional(),
  ...fields,
  initial_balance_cents: fields.initial_balance_cents.optional(),
  monthly_contribution_cents: fields.monthly_contribution_cents.optional(),
  apply_to_open_cycles: z.boolean().optional(),
});
export type CreateGoalBody = z.infer<typeof createGoalSchema>;

/** Corpo de `PATCH {ws}/goals/{id}` (BE-124): só o que muda; `archived: false` restaura. */
export const updateGoalSchema = createGoalSchema
  .omit({ id: true })
  .partial()
  .extend({ archived: z.literal(false).optional() });
export type UpdateGoalBody = z.infer<typeof updateGoalSchema>;
