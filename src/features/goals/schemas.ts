import { z } from '@/lib/zod';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import type { Goal } from './types';

const HEX = /^#[0-9a-fA-F]{6}$/;

const fields = {
  name: z.string().trim().min(1, t('validation.goalName')).max(80, t('validation.goalName')),
  /** Sem alvo: `null` (BE-215). */
  target_cents: z
    .number(t('validation.goalTarget'))
    .int()
    .positive(t('validation.goalTarget'))
    .nullable(),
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
  target_cents: fields.target_cents.optional(),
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

/** Formulário da reserva (FE-093). Data, cor e notas vazias são `''`; vão como `null`. */
export const goalFormSchema = z.object({
  name: fields.name,
  target_cents: fields.target_cents,
  monthly_contribution_cents: z.number().int().nonnegative().nullable(),
  initial_balance_cents: z.number().int().nonnegative().nullable(),
  target_date: z.union([z.literal(''), z.iso.date(t('validation.goalDate'))]),
  color: z
    .string()
    .trim()
    .refine((v) => v === '' || HEX.test(v), t('validation.color')),
  notes: z.string().trim().max(500, t('validation.goalNotes')),
  apply_to_open_cycles: z.boolean(),
});
export type GoalFormValues = z.input<typeof goalFormSchema>;
export type GoalFormData = z.output<typeof goalFormSchema>;

export function goalFormDefaults(goal?: Goal | null): GoalFormValues {
  return {
    name: goal?.name ?? '',
    target_cents: goal?.target_cents ?? null,
    monthly_contribution_cents: goal?.monthly_contribution_cents || null,
    initial_balance_cents: goal?.initial_balance_cents || null,
    target_date: goal?.target_date ?? '',
    color: goal?.color?.toUpperCase() ?? '',
    notes: goal?.notes ?? '',
    apply_to_open_cycles: true,
  };
}

/** Formulário → campos da API. Aporte e saldo inicial vazios valem zero; sem alvo, não há data. */
export function toGoalFields(v: GoalFormData) {
  return {
    name: v.name,
    target_cents: v.target_cents,
    monthly_contribution_cents: v.monthly_contribution_cents ?? 0,
    initial_balance_cents: v.initial_balance_cents ?? 0,
    target_date: v.target_cents === null ? null : v.target_date || null,
    color: v.color ? v.color.toUpperCase() : null,
    notes: v.notes || null,
  } satisfies CreateGoalBody;
}

/** O que entra na conta do aporte planejado: mudar um deles pode mexer nos ciclos já criados. */
const PLAN_FIELDS = [
  'target_cents',
  'monthly_contribution_cents',
  'initial_balance_cents',
] as const satisfies readonly (keyof GoalFormValues)[];

export const changesPlan = (goal: Goal, v: Pick<GoalFormValues, (typeof PLAN_FIELDS)[number]>) =>
  PLAN_FIELDS.some((key) => (v[key] ?? 0) !== (goal[key] ?? 0));

/**
 * Corpo do `PATCH`: só o que mudou, e `apply_to_open_cycles` quando a mudança mexe no planejado.
 * Vazio: nada a salvar.
 */
export function goalChanges(goal: Goal, v: GoalFormData): UpdateGoalBody {
  const next = toGoalFields(v);
  const current = { ...goal, color: goal.color?.toUpperCase() ?? null };
  const changed = Object.entries(next).filter(
    ([key, value]) => value !== current[key as keyof typeof next],
  );
  return {
    ...(Object.fromEntries(changed) as UpdateGoalBody),
    ...(changesPlan(goal, v) ? { apply_to_open_cycles: v.apply_to_open_cycles } : {}),
  };
}

/** Corpo de `POST {ws}/goals/{id}/movements` (BE-125): um valor com sinal, ou `fulfill_plan`. */
export const createGoalMovementSchema = z
  .strictObject({
    id: z.uuid().optional(),
    amount_cents: z
      .number()
      .int()
      .refine((v) => v !== 0)
      .optional(),
    fulfill_plan: z.literal(true).optional(),
    occurred_on: z.iso.date().optional(),
    cycle_id: z.uuid().optional(),
    notes: z.string().max(500).nullable().optional(),
  })
  .refine((m) => (m.amount_cents === undefined) !== (m.fulfill_plan === undefined), {
    path: ['amount_cents'],
  });
export type CreateGoalMovementBody = z.infer<typeof createGoalMovementSchema>;

/** Corpo de `PUT {ws}/cycles/{id}/goals/{goalId}/plan` (BE-126). */
export const putGoalPlanSchema = z.strictObject({ planned_cents: z.number().int().nonnegative() });

/** Corpo de `PUT {ws}/goals/{id}/balance` (BE-215). */
export const putGoalBalanceSchema = z.strictObject({
  balance_cents: z.number().int().nonnegative(),
});

export type MovementKind = 'deposit' | 'withdrawal';

/** Formulário de aportar e retirar (FE-094). O valor é sem sinal; retirada não passa do saldo. */
export const movementFormSchema = (kind: MovementKind, balanceCents: number) =>
  z.object({
    amount_cents: z
      .number()
      .int()
      .nullable()
      .refine((v) => v !== null && v > 0, t('validation.movementAmount'))
      .refine(
        (v) => kind === 'deposit' || v === null || v <= balanceCents,
        t('goals.movement.overBalance', { balance: formatMoney(balanceCents) }),
      ),
    occurred_on: z.iso.date(t('validation.goalDate')),
    notes: z.string().trim().max(500, t('validation.goalNotes')),
  });
export type MovementFormValues = z.infer<ReturnType<typeof movementFormSchema>>;
