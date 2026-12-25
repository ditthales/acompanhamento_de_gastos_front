import { z } from '@/lib/zod';
import { t } from '@/i18n/pt-BR';
import { addMonths } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import type { SplitBody } from '@/features/split-rules/lib/split-editor';
import {
  fromInstallment,
  resolveTotal,
  type PlanAmounts,
  type ResolvedAmounts,
} from './lib/plan-math';

/**
 * Compra parcelada (FE-061). Dois níveis: o corpo da API (`POST {ws}/installment-plans`, BE-081),
 * que os mocks (FE-007) usam para validar, e o formulário do diálogo, que vira esse corpo.
 */

/** `X/Y` na descrição ("Notebook 6/12"): o servidor recusa, porque a parcela é calculada. */
export const COUNTER = /\b\d{1,3}\s*\/\s*\d{1,3}\b/;

/** Parte de uma pessoa em cada parcela (BE-169). */
const share = z.strictObject({ person_id: z.uuid(), amount_cents: z.number().int().positive() });

/** Dia combinado com a pessoa (BE-175, BE-177). */
const dueDay = z.number().int().min(1).max(31).nullable();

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
  type: z.enum(['expense', 'income']).optional(),
  account_id: z.uuid().optional(),
  counterparty_person_id: z.uuid().optional(),
  due_day: dueDay.optional(),
  category_id: z.uuid().nullable().optional(),
  split_rule_id: z.uuid().nullable().optional(),
  shares: z.array(share).optional(),
  installments_count: z.number().int().min(1).max(480),
  installment_amount_cents: z.number().int().positive().optional(),
  first_installment_amount_cents: z.number().int().positive().optional(),
  total_amount_cents: z.number().int().positive().optional(),
  first_reference_month: month.optional(),
  current_installment: z.number().int().min(1).optional(),
  current_reference_month: month.optional(),
  purchase_date: z.iso.date().nullable().optional(),
});
export type CreatePlanBody = z.input<typeof createPlanSchema>;

/** `expense`: eu pago. `income`: uma pessoa me paga (BE-175). */
export type PlanType = 'expense' | 'income';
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
    type: z.enum(['expense', 'income']),
    account_id: z.string().nullable(),
    counterparty_person_id: z.string().nullable(),
    due_day: z.string(),
    category_id: z.string().nullable(),
    amount_mode: z.enum(['installment', 'total']),
    amount_cents: z
      .number()
      .nullable()
      .refine((v) => v !== null && v > 0, t('installments.validation.amount')),
    /** "A primeira parcela é diferente" (BE-130). */
    first_different: z.boolean(),
    first_amount_cents: z.number().nullable(),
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
    // Com a pessoa, a conta é só de onde o dinheiro sai (BE-177).
    if (v.type === 'expense' && v.account_id === null && v.counterparty_person_id === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['account_id'],
        message: t('installments.validation.account'),
      });
    }
    if (v.type === 'income' && v.counterparty_person_id === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['counterparty_person_id'],
        message: t('installments.validation.person'),
      });
    }
    if (
      (v.type === 'income' || v.counterparty_person_id !== null) &&
      v.due_day.trim() !== '' &&
      !(positiveInt(v.due_day) && Number(v.due_day) <= 31)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['due_day'],
        message: t('installments.validation.day'),
      });
    }
    if (firstDiffers(v) && !(v.first_amount_cents !== null && v.first_amount_cents > 0)) {
      ctx.addIssue({
        code: 'custom',
        path: ['first_amount_cents'],
        message: t('installments.validation.amount'),
      });
    } else {
      const resolved = resolvedAmounts(v);
      if (resolved && !resolved.ok) {
        ctx.addIssue({
          code: 'custom',
          path: [resolved.issue === 'total_too_small' ? 'amount_cents' : 'first_amount_cents'],
          message: amountsProblem(resolved),
        });
      }
    }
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
  type?: PlanType;
  description?: string;
  account_id?: string | null;
  counterparty_person_id?: string | null;
  category_id?: string | null;
  amount_cents?: number | null;
}

/** Valores iniciais. A data da compra começa vazia: numa compra antiga, hoje estaria errado. */
export function planFormDefaults(prefill: PlanFormDefaults, currentMonth: string): PlanFormValues {
  return {
    type: prefill.type ?? 'expense',
    description: prefill.description ?? '',
    account_id: prefill.account_id ?? null,
    counterparty_person_id: prefill.counterparty_person_id ?? null,
    due_day: '',
    category_id: prefill.category_id ?? null,
    amount_mode: 'installment',
    amount_cents: prefill.amount_cents ?? null,
    first_different: false,
    first_amount_cents: null,
    installments_count: '',
    start_mode: 'now',
    current_installment: '',
    current_month: currentMonth.slice(0, 7),
    first_month: currentMonth.slice(0, 7),
    purchase_date: '',
  };
}

type AmountFields = Pick<
  PlanFormValues,
  'amount_mode' | 'amount_cents' | 'first_different' | 'first_amount_cents' | 'installments_count'
>;

/** A primeira parcela tem valor próprio? Com uma parcela só, a primeira é a única. */
export const firstDiffers = (v: Pick<AmountFields, 'first_different' | 'installments_count'>) =>
  v.first_different && Number(v.installments_count) !== 1;

/** As parcelas que o servidor vai gravar (BE-130), ou `null` enquanto falta preencher. */
export function resolvedAmounts(v: AmountFields): ResolvedAmounts | null {
  const count = Number(v.installments_count);
  if (v.amount_cents === null || v.amount_cents <= 0) return null;
  if (!positiveInt(v.installments_count) || count > 480) return null;
  const differs = firstDiffers(v);
  const first = differs ? v.first_amount_cents : null;
  if (differs && (first === null || first <= 0)) return null;
  return v.amount_mode === 'installment'
    ? { ok: true, amounts: fromInstallment(v.amount_cents, count, first) }
    : resolveTotal(v.amount_cents, count, first);
}

/** Por que as parcelas não fecham com o total, com a sugestão. */
export function amountsProblem(problem: Extract<ResolvedAmounts, { ok: false }>): string {
  return problem.issue === 'total_too_small'
    ? t('installments.errors.total_too_small')
    : t('installments.errors.installments_do_not_match_total', {
        first: formatMoney(problem.suggestion.first_installment_amount_cents),
        amount: formatMoney(problem.suggestion.installment_amount_cents),
      });
}

const sameAmounts = (a: PlanAmounts, b: PlanAmounts) =>
  a.installment_amount_cents === b.installment_amount_cents &&
  (a.first_installment_amount_cents ?? null) === (b.first_installment_amount_cents ?? null);

/** Formulário (já validado) → corpo do `POST`. "Começa agora" usa o mês do ciclo atual. */
export function toPlanBody(
  v: PlanFormValues,
  { currentMonth, split }: { currentMonth: string; split: SplitBody },
): CreatePlanBody {
  const count = Number(v.installments_count);
  const amount = v.amount_cents!;
  const first = firstDiffers(v) ? v.first_amount_cents! : null;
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
    ...(v.type === 'income' ? { type: 'income' as const } : {}),
    ...(v.type === 'expense' && v.account_id !== null ? { account_id: v.account_id } : {}),
    ...(v.counterparty_person_id !== null
      ? {
          counterparty_person_id: v.counterparty_person_id,
          due_day: v.due_day.trim() === '' ? null : Number(v.due_day),
        }
      : {}),
    category_id: v.category_id,
    // Receita não se divide.
    ...(v.type === 'income' ? {} : split),
    installments_count: count,
    ...(v.amount_mode === 'installment'
      ? { installment_amount_cents: amount }
      : { total_amount_cents: amount }),
    ...(first !== null ? { first_installment_amount_cents: first } : {}),
    ...start,
    purchase_date: v.purchase_date === '' ? null : v.purchase_date,
  };
}

/** Corpo de `PATCH {ws}/installment-plans/{id}` (BE-083): só os campos que mudam. */
export const updatePlanSchema = z.strictObject({
  description: createPlanSchema.shape.description.optional(),
  account_id: z.uuid().nullable().optional(),
  counterparty_person_id: z.uuid().nullable().optional(),
  due_day: dueDay.optional(),
  category_id: z.uuid().nullable().optional(),
  split_rule_id: z.uuid().nullable().optional(),
  shares: z.array(share).optional(),
  installments_count: z.number().int().min(1).max(480).optional(),
  installment_amount_cents: z.number().int().positive().optional(),
  first_installment_amount_cents: z.number().int().positive().optional(),
  total_amount_cents: z.number().int().positive().nullable().optional(),
  first_reference_month: month.optional(),
  purchase_date: z.iso.date().nullable().optional(),
});
export type UpdatePlanBody = z.input<typeof updatePlanSchema>;

/** O plano que o formulário corrige (FE-062): só o que ele mostra. */
export interface EditablePlan {
  type: PlanType;
  description: string;
  account_id: string | null;
  counterparty_person_id: string | null;
  due_day: number | null;
  category_id: string | null;
  split_rule_id: string | null;
  shares: { person_id: string; person_name: string; amount_cents: number }[];
  installment_amount_cents: number;
  first_installment_amount_cents?: number | null;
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
    type: plan.type,
    description: plan.description,
    account_id: plan.account_id,
    counterparty_person_id: plan.counterparty_person_id,
    due_day: plan.due_day === null ? '' : String(plan.due_day),
    category_id: plan.category_id,
    amount_mode: 'installment',
    amount_cents: plan.installment_amount_cents,
    first_different: (plan.first_installment_amount_cents ?? null) !== null,
    first_amount_cents: plan.first_installment_amount_cents ?? null,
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
 * jul/26). `split` já vem só com o que mudou (`splitChange`). "Valor total" manda o total, e o servidor recalcula as parcelas
 * (BE-130).
 */
export function toPlanChanges(
  v: PlanFormValues,
  plan: EditablePlan,
  { currentMonth, split }: { currentMonth: string; split: SplitBody },
): UpdatePlanBody {
  const body = toPlanBody(v, { currentMonth, split: {} });
  const first =
    body.first_reference_month ??
    addMonths(body.current_reference_month!, -(body.current_installment! - 1));
  const changes: UpdatePlanBody = { ...split };
  if (body.description !== plan.description) changes.description = body.description;
  const personId = body.counterparty_person_id ?? null;
  if (personId !== plan.counterparty_person_id) changes.counterparty_person_id = personId;
  // Sem a pessoa, o servidor apaga o dia.
  if (personId !== null && body.due_day !== plan.due_day) changes.due_day = body.due_day;
  if (plan.type === 'expense' && (body.account_id ?? null) !== plan.account_id) {
    changes.account_id = body.account_id ?? null;
  }
  if ((body.category_id ?? null) !== plan.category_id) changes.category_id = body.category_id;
  if (body.installments_count !== plan.installments_count) {
    changes.installments_count = body.installments_count;
  }
  const resolved = resolvedAmounts(v);
  const amountsChanged = resolved?.ok === true && !sameAmounts(resolved.amounts, plan);
  const byTotal = body.total_amount_cents !== undefined;
  if (
    amountsChanged ||
    (byTotal &&
      (body.total_amount_cents !== plan.total_amount_cents ||
        changes.installments_count !== undefined))
  ) {
    // Os valores vão sempre juntos: a primeira sozinha faria o servidor redividir o total guardado,
    // e a parcela sozinha deixa todas iguais.
    if (byTotal) changes.total_amount_cents = body.total_amount_cents;
    else changes.installment_amount_cents = body.installment_amount_cents;
    if (body.first_installment_amount_cents !== undefined) {
      changes.first_installment_amount_cents = body.first_installment_amount_cents;
    }
  }
  if (first !== plan.first_reference_month) changes.first_reference_month = first;
  if ((body.purchase_date ?? null) !== plan.purchase_date) {
    changes.purchase_date = body.purchase_date ?? null;
  }
  return changes;
}
