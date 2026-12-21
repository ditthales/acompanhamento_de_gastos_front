import { z } from 'zod';
import { t } from '@/i18n/pt-BR';
import { addMonths } from '@/lib/dates';
import { installmentFromTotal } from './lib/plan-math';

/**
 * Compra parcelada (FE-061). Dois níveis: o corpo da API (`POST {ws}/installment-plans`, BE-081),
 * que os mocks (FE-007) usam para validar, e o formulário do diálogo, que vira esse corpo.
 */

/** `X/Y` na descrição ("Notebook 6/12"): o servidor recusa, porque a parcela é calculada. */
export const COUNTER = /\b\d{1,3}\s*\/\s*\d{1,3}\b/;

const month = z.iso.date().refine((v) => v.endsWith('-01'), 'must be the first day of a month');

/** Corpo de `POST {ws}/installment-plans` (BE-081). */
export const createPlanSchema = z.strictObject({
  id: z.uuid().optional(),
  description: z
    .string()
    .trim()
    .min(1)
    .max(140)
    .refine((s) => !COUNTER.test(s), 'must not contain the installment counter (X/Y)'),
  account_id: z.uuid(),
  category_id: z.uuid().nullable().optional(),
  split_rule_id: z.uuid().nullable().optional(),
  installments_count: z.number().int().min(1).max(480),
  installment_amount_cents: z.number().int().positive().optional(),
  total_amount_cents: z.number().int().positive().optional(),
  first_reference_month: month.optional(),
  current_installment: z.number().int().min(1).optional(),
  current_reference_month: month.optional(),
  purchase_date: z.iso.date().nullable().optional(),
});
export type CreatePlanBody = z.input<typeof createPlanSchema>;

export type AmountMode = 'installment' | 'total';
export type StartMode = 'now' | 'paying' | 'starts';

const monthInput = /^\d{4}-\d{2}$/;
const positiveInt = (v: string) => /^\d+$/.test(v.trim()) && Number(v) >= 1;

/** Formulário do diálogo. Números e meses ficam em texto (campos livres) até salvar. */
export const planFormSchema = z
  .object({
    description: z
      .string()
      .trim()
      .min(1, t('validation.description'))
      .max(140, t('validation.description'))
      .refine((s) => !COUNTER.test(s), t('installments.validation.counter')),
    account_id: z
      .string()
      .nullable()
      .refine((v) => v !== null, t('installments.validation.account')),
    category_id: z.string().nullable(),
    amount_mode: z.enum(['installment', 'total']),
    amount_cents: z
      .number()
      .nullable()
      .refine((v) => v !== null && v > 0, t('installments.validation.amount')),
    installments_count: z
      .string()
      .refine((v) => positiveInt(v) && Number(v) <= 480, t('installments.validation.count')),
    start_mode: z.enum(['now', 'paying', 'starts']),
    current_installment: z.string(),
    current_month: z.string(),
    first_month: z.string(),
    purchase_date: z.string(),
  })
  .superRefine((v, ctx) => {
    if (v.start_mode === 'paying') {
      if (!positiveInt(v.current_installment)) {
        ctx.addIssue({
          code: 'custom',
          path: ['current_installment'],
          message: t('installments.validation.current'),
        });
      } else if (
        positiveInt(v.installments_count) &&
        +v.current_installment > +v.installments_count
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['current_installment'],
          message: t('installments.validation.currentOutOfRange', { count: v.installments_count }),
        });
      }
      if (!monthInput.test(v.current_month)) {
        ctx.addIssue({
          code: 'custom',
          path: ['current_month'],
          message: t('installments.validation.month'),
        });
      }
    }
    if (v.start_mode === 'starts' && !monthInput.test(v.first_month)) {
      ctx.addIssue({
        code: 'custom',
        path: ['first_month'],
        message: t('installments.validation.month'),
      });
    }
  });
export type PlanFormValues = z.input<typeof planFormSchema>;

export interface PlanFormDefaults {
  description?: string;
  account_id?: string | null;
  category_id?: string | null;
  amount_cents?: number | null;
}

/** Valores iniciais. A data da compra começa vazia: numa compra antiga, hoje estaria errado. */
export function planFormDefaults(prefill: PlanFormDefaults, currentMonth: string): PlanFormValues {
  return {
    description: prefill.description ?? '',
    account_id: prefill.account_id ?? null,
    category_id: prefill.category_id ?? null,
    amount_mode: 'installment',
    amount_cents: prefill.amount_cents ?? null,
    installments_count: '',
    start_mode: 'now',
    current_installment: '',
    current_month: currentMonth.slice(0, 7),
    first_month: currentMonth.slice(0, 7),
    purchase_date: '',
  };
}

/** Parcela que o servidor vai gravar (do total, arredondada, quando o modo é "Valor total"). */
export function installmentCents(v: PlanFormValues): number | null {
  const count = Number(v.installments_count);
  if (v.amount_cents === null || v.amount_cents <= 0) return null;
  if (v.amount_mode === 'installment') return v.amount_cents;
  return positiveInt(v.installments_count) ? installmentFromTotal(v.amount_cents, count) : null;
}

/** Formulário (já validado) → corpo do `POST`. "Começa agora" usa o mês do ciclo atual. */
export function toPlanBody(
  v: PlanFormValues,
  { currentMonth, splitRuleId }: { currentMonth: string; splitRuleId: string | null },
): CreatePlanBody {
  const count = Number(v.installments_count);
  const amount = v.amount_cents!;
  const start =
    v.start_mode === 'paying'
      ? {
          current_installment: Number(v.current_installment),
          current_reference_month: `${v.current_month}-01`,
        }
      : {
          first_reference_month: v.start_mode === 'now' ? currentMonth : `${v.first_month}-01`,
        };
  return {
    description: v.description.trim(),
    account_id: v.account_id!,
    category_id: v.category_id,
    ...(splitRuleId ? { split_rule_id: splitRuleId } : {}),
    installments_count: count,
    ...(v.amount_mode === 'installment'
      ? { installment_amount_cents: amount }
      : { total_amount_cents: amount }),
    ...start,
    purchase_date: v.purchase_date === '' ? null : v.purchase_date,
  };
}

/** Corpo de `PATCH {ws}/installment-plans/{id}` (BE-083): só os campos que mudam. */
export const updatePlanSchema = z.strictObject({
  description: createPlanSchema.shape.description.optional(),
  account_id: z.uuid().optional(),
  category_id: z.uuid().nullable().optional(),
  split_rule_id: z.uuid().nullable().optional(),
  installments_count: z.number().int().min(1).max(480).optional(),
  installment_amount_cents: z.number().int().positive().optional(),
  total_amount_cents: z.number().int().positive().nullable().optional(),
  first_reference_month: month.optional(),
  purchase_date: z.iso.date().nullable().optional(),
});
export type UpdatePlanBody = z.input<typeof updatePlanSchema>;

/** O plano que o formulário corrige (FE-062): só o que ele mostra. */
export interface EditablePlan {
  description: string;
  account_id: string;
  category_id: string | null;
  split_rule_id: string | null;
  installment_amount_cents: number;
  installments_count: number;
  first_reference_month: string;
  total_amount_cents: number | null;
  purchase_date: string | null;
}

/**
 * Valores iniciais da edição: o início como "Começa em" no mês da 1ª parcela, que é o que o
 * `PATCH` grava; "Já estou pagando" continua disponível e é convertido ao salvar.
 */
export function planFormFromPlan(plan: EditablePlan, currentMonth: string): PlanFormValues {
  return {
    description: plan.description,
    account_id: plan.account_id,
    category_id: plan.category_id,
    amount_mode: 'installment',
    amount_cents: plan.installment_amount_cents,
    installments_count: String(plan.installments_count),
    start_mode: 'starts',
    current_installment: '',
    current_month: currentMonth.slice(0, 7),
    first_month: plan.first_reference_month.slice(0, 7),
    purchase_date: plan.purchase_date ?? '',
  };
}

/**
 * Formulário (já validado) → `PATCH` só com o que mudou. O `PATCH` não aceita a parcela atual:
 * "Já estou pagando" vira `first_reference_month = mês − (parcela − 1)` ("na 6ª em dez/26" →
 * jul/26). "Valor total" manda só o total, e o servidor recalcula a parcela.
 */
export function toPlanChanges(
  v: PlanFormValues,
  plan: EditablePlan,
  { currentMonth, splitRuleId }: { currentMonth: string; splitRuleId: string | null },
): UpdatePlanBody {
  const body = toPlanBody(v, { currentMonth, splitRuleId });
  const first =
    body.first_reference_month ??
    addMonths(body.current_reference_month!, -(body.current_installment! - 1));
  const changes: UpdatePlanBody = {};
  if (body.description !== plan.description) changes.description = body.description;
  if (body.account_id !== plan.account_id) changes.account_id = body.account_id;
  if ((body.category_id ?? null) !== plan.category_id) changes.category_id = body.category_id;
  if (splitRuleId !== plan.split_rule_id) changes.split_rule_id = splitRuleId;
  if (body.installments_count !== plan.installments_count) {
    changes.installments_count = body.installments_count;
  }
  if (
    body.installment_amount_cents !== undefined &&
    body.installment_amount_cents !== plan.installment_amount_cents
  ) {
    changes.installment_amount_cents = body.installment_amount_cents;
  }
  if (
    body.total_amount_cents !== undefined &&
    (body.total_amount_cents !== plan.total_amount_cents ||
      changes.installments_count !== undefined)
  ) {
    changes.total_amount_cents = body.total_amount_cents;
  }
  if (first !== plan.first_reference_month) changes.first_reference_month = first;
  if ((body.purchase_date ?? null) !== plan.purchase_date) {
    changes.purchase_date = body.purchase_date ?? null;
  }
  return changes;
}
