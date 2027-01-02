import { z } from '@/lib/zod';
import { t } from '@/i18n/pt-BR';
import type { SplitBody } from '@/features/split-rules/lib/split-editor';
import {
  INTERVAL_UNITS,
  intervalOf,
  isMonthly,
  isMonthlyInterval,
  repeatOf,
  REPEATS,
  type IntervalUnit,
} from './lib/interval';
import type { RecurringTemplate } from './types';

/**
 * Itens recorrentes (FE-024). Dois níveis: os corpos da API (`POST`/`PATCH`, BE-091 e BE-092), que
 * os mocks (FE-007) usam para validar, e o formulário da tela, que vira um desses corpos.
 */

const month = z.iso.date().refine((v) => v.endsWith('-01'), 'must be the first day of a month');

const fields = {
  type: z.enum(['expense', 'income']),
  description: z.string().trim().min(1).max(140),
  amount_cents: z.number().int().positive(),
  account_id: z.uuid().nullable().optional(),
  category_id: z.uuid().nullable().optional(),
  counterparty_person_id: z.uuid().nullable().optional(),
  split_rule_id: z.uuid().nullable().optional(),
  shares: z
    .array(z.strictObject({ person_id: z.uuid(), amount_cents: z.number().int().positive() }))
    .optional(),
  day_of_month: z.number().int().min(1).max(31).nullable().optional(),
  interval_unit: z.enum(INTERVAL_UNITS).optional(),
  interval_count: z.number().int().min(1).max(999).optional(),
  anchor_on: z.iso.date().nullable().optional(),
  starts_on_month: month,
  ends_on_month: month.nullable().optional(),
};

/** `ends_on_month` antes de `starts_on_month` dá `400`, como no backend. */
const endsAfterStart = (
  v: { starts_on_month?: string | undefined; ends_on_month?: string | null | undefined },
  ctx: z.RefinementCtx,
) => {
  if (v.starts_on_month && v.ends_on_month && v.ends_on_month < v.starts_on_month) {
    ctx.addIssue({
      code: 'custom',
      path: ['ends_on_month'],
      message: 'must not be before starts_on_month',
    });
  }
};

/** Corpo de `POST {ws}/recurring-templates` (BE-091). */
export const createRecurringSchema = z
  .strictObject({
    id: z.uuid().optional(),
    ...fields,
    starts_on_month: fields.starts_on_month.optional(),
    apply_to_open_cycles: z.boolean().optional(),
  })
  .superRefine(endsAfterStart);
export type CreateRecurringBody = z.input<typeof createRecurringSchema>;

/** Corpo de `PATCH {ws}/recurring-templates/{id}` (BE-092): tudo opcional. */
export const updateRecurringSchema = z
  .strictObject({
    ...fields,
    type: fields.type.optional(),
    description: fields.description.optional(),
    amount_cents: fields.amount_cents.optional(),
    starts_on_month: fields.starts_on_month.optional(),
    archived: z.literal(false).optional(),
    apply_to_pending: z.boolean().optional(),
  })
  .superRefine(endsAfterStart);
export type UpdateRecurringBody = z.input<typeof updateRecurringSchema>;

/**
 * Formulário da tela. Os meses vêm do `<input type="month">` (`YYYY-MM`); o dia é texto livre
 * (vazio = sem dia).
 */
export const recurringFormSchema = z
  .object({
    type: z.enum(['expense', 'income']),
    description: z
      .string()
      .trim()
      .min(1, t('validation.description'))
      .max(140, t('validation.description')),
    amount_cents: z
      .number({ error: t('recurring.validation.amount') })
      .int()
      .positive(t('recurring.validation.amount'))
      .nullable()
      .refine((v) => v !== null, t('recurring.validation.amount')),
    day_of_month: z
      .string()
      .trim()
      .refine((v) => v === '' || (/^\d+$/.test(v) && +v >= 1 && +v <= 31), t('validation.day')),
    repeat: z.enum(REPEATS),
    /** Só no "Personalizado". */
    every: z.string().trim(),
    unit: z.enum(INTERVAL_UNITS),
    /** Fora do mensal, no lugar do dia e do "Começa em". */
    next_on: z.string(),
    account_id: z.string().nullable(),
    category_id: z.string().nullable(),
    counterparty_person_id: z.string().nullable(),
    starts_on: z.string().regex(/^\d{4}-\d{2}$/, t('recurring.validation.month')),
    ends_on: z
      .string()
      .refine((v) => v === '' || /^\d{4}-\d{2}$/.test(v), t('recurring.validation.month')),
    apply: z.boolean(),
  })
  .superRefine((v, ctx) => {
    const issue = (path: 'every' | 'next_on', message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });
    if (v.repeat === 'custom' && !(/^\d{1,3}$/.test(v.every) && +v.every >= 1)) {
      issue('every', t('recurring.validation.every'));
    }
    if (v.repeat !== 'monthly' && !z.iso.date().safeParse(v.next_on).success) {
      issue('next_on', t('recurring.validation.nextOn'));
    }
    const first = v.repeat === 'monthly' ? v.starts_on : v.next_on.slice(0, 7);
    if (v.ends_on && first && v.ends_on < first) {
      ctx.addIssue({
        code: 'custom',
        path: ['ends_on'],
        message: t('recurring.validation.endsBeforeStart'),
      });
    }
  });
export type RecurringFormValues = z.input<typeof recurringFormSchema>;
export type RecurringFormData = z.output<typeof recurringFormSchema>;

/** `2026-12-01` → `2026-12` (valor do `<input type="month">`). */
const toMonthInput = (iso: string | null) => (iso ? iso.slice(0, 7) : '');
const fromMonthInput = (value: string) => (value === '' ? null : `${value}-01`);

/** "Repete" e os campos dele. O mensal deixa pronto "a cada 2 meses" para quem abrir o personalizado. */
function repeatDefaults(template: RecurringTemplate | null | undefined) {
  if (!template || isMonthly(template)) {
    return { repeat: 'monthly' as const, every: '2', unit: 'month' as const, next_on: '' };
  }
  return {
    repeat: repeatOf(template),
    every: String(template.interval_count),
    unit: template.interval_unit,
    // Encerrado não tem próxima: a âncora mostra de onde ele era contado.
    next_on: template.next_on ?? template.anchor_on ?? '',
  };
}

export function recurringFormDefaults(
  template: RecurringTemplate | null | undefined,
  currentMonth: string,
): RecurringFormValues {
  return {
    type: template?.type ?? 'expense',
    description: template?.description ?? '',
    amount_cents: template?.amount_cents ?? null,
    day_of_month: template?.day_of_month ? String(template.day_of_month) : '',
    ...repeatDefaults(template),
    account_id: template?.account_id ?? null,
    category_id: template?.category_id ?? null,
    counterparty_person_id: template?.counterparty_person_id ?? null,
    starts_on: toMonthInput(template?.starts_on_month ?? currentMonth),
    ends_on: toMonthInput(template?.ends_on_month ?? null),
    // Criar: "lançar também nos ciclos abertos" vem marcado. Editar: "atualizar pendentes" não.
    apply: !template,
  };
}

/** Corpo do `PATCH` com o que mudou, inclusive a divisão. */
export type RecurringChanges = Partial<RecurringFields> & {
  split_rule_id?: string | null;
  shares?: { person_id: string; amount_cents: number }[];
};

export interface RecurringFields {
  type: 'expense' | 'income';
  description: string;
  amount_cents: number;
  account_id: string | null;
  category_id: string | null;
  counterparty_person_id: string | null;
  /** No mensal. */
  day_of_month?: number | null;
  starts_on_month?: string;
  /** Fora dele (FE-188), ou ao voltar a ele. */
  interval_unit?: IntervalUnit;
  interval_count?: number;
  anchor_on?: string;
  ends_on_month: string | null;
}

/**
 * O que "Repete" manda (FE-188). Mensal: dia e primeiro mês, sem intervalo, que é o padrão da API. "A cada 1
 * mês" também é mensal, com o dia e o mês da data escolhida.
 */
function scheduleFields(v: RecurringFormData): Partial<RecurringFields> {
  const interval = intervalOf(v.repeat, v.every, v.unit);
  if (!isMonthlyInterval(interval)) return { ...interval, anchor_on: v.next_on };
  if (v.repeat === 'custom') {
    return {
      day_of_month: Number(v.next_on.slice(8, 10)),
      starts_on_month: fromMonthInput(v.next_on.slice(0, 7))!,
    };
  }
  return {
    day_of_month: v.day_of_month === '' ? null : Number(v.day_of_month),
    starts_on_month: fromMonthInput(v.starts_on)!,
  };
}

/** Formulário → campos da API. A divisão fica no `SplitState`, fora daqui (FE-128). */
export function toRecurringFields(v: RecurringFormData): RecurringFields {
  return {
    type: v.type,
    description: v.description,
    amount_cents: v.amount_cents,
    ...scheduleFields(v),
    account_id: v.account_id,
    category_id: v.category_id,
    counterparty_person_id: v.counterparty_person_id,
    ends_on_month: fromMonthInput(v.ends_on),
  };
}

/** O calendário de um modelo não mudou? A data do formulário é a próxima, e não a âncora. */
const sameSchedule = (template: RecurringTemplate, next: RecurringFields) =>
  next.interval_unit === template.interval_unit &&
  next.interval_count === template.interval_count &&
  next.anchor_on === (template.next_on ?? template.anchor_on);

/**
 * Só o que mudou em relação ao modelo (corpo do `PATCH`, sem `apply_to_pending`). `split` já vem só
 * com o que mudou (`splitChange`).
 */
export function recurringChanges(
  template: RecurringTemplate,
  v: RecurringFormData,
  split: SplitBody = {},
): RecurringChanges {
  const next = toRecurringFields(v);
  if (next.anchor_on !== undefined && sameSchedule(template, next)) {
    delete next.interval_unit;
    delete next.interval_count;
    delete next.anchor_on;
  } else if (next.anchor_on === undefined && !isMonthly(template)) {
    Object.assign(next, { interval_unit: 'month', interval_count: 1 });
  }
  const body: Partial<Record<keyof RecurringFields, unknown>> = {};
  for (const key of Object.keys(next) as (keyof RecurringFields)[]) {
    if (next[key] !== (template[key] ?? null)) body[key] = next[key];
  }
  return { ...(body as Partial<RecurringFields>), ...split };
}

/**
 * Campos que mudam o lançamento gerado (BE-092 reescreve descrição, valor, referências, vencimento e
 * partes). Mudar só início ou fim não mexe nos lançamentos já gerados.
 */
const TRANSACTION_FIELDS: (keyof RecurringChanges)[] = [
  'type',
  'description',
  'amount_cents',
  'day_of_month',
  'interval_unit',
  'interval_count',
  'anchor_on',
  'account_id',
  'category_id',
  'counterparty_person_id',
  'split_rule_id',
  'shares',
];

export const changesTransactions = (changes: RecurringChanges) =>
  TRANSACTION_FIELDS.some((key) => key in changes);

export type RecurringPhase = 'active' | 'ended' | 'upcoming' | 'archived';

/**
 * Situação do modelo no mês de referência. `is_active_now: false` não quer dizer só "encerrado":
 * também é `false` antes de começar (BE-090), então a tela olha as datas. `currentMonth` é o mês
 * de hoje (dia 1), o mesmo que o backend usa quando não há ciclo aberto.
 */
export function recurringPhase(template: RecurringTemplate, currentMonth: string): RecurringPhase {
  if (template.archived_at !== null) return 'archived';
  if (template.is_active_now) return 'active';
  // Fora do mensal, inativo é só quando não há mais renovação (FE-188).
  if (!isMonthly(template)) return 'ended';
  if (template.ends_on_month !== null && template.ends_on_month < currentMonth) return 'ended';
  if (template.starts_on_month > currentMonth) return 'upcoming';
  return 'active';
}
