import { z } from '@/lib/zod';
import { t } from '@/i18n/pt-BR';
import type { CreateCycleBody, Cycle, UpdateCycleBody } from './types';

/**
 * Corpo de `PATCH {ws}/cycles/{id}` (BE-054): rótulo (1 a 40), notas (até 1000) e datas. Os mocks
 * validam com ele; o formulário de edição usa `editCycleSchema`.
 */
const isoDate = z.iso.date(t('validation.date'));
const label = z
  .string()
  .trim()
  .min(1, t('cycles.validation.label'))
  .max(40, t('cycles.validation.label'));
const notes = z.string().max(1000, t('validation.notes'));

export const updateCycleSchema = z.strictObject({
  label: label.optional(),
  notes: notes.nullable().optional(),
  start_date: isoDate.optional(),
  end_date: isoDate.optional(),
});

/** Corpo de `POST {ws}/cycles` (BE-052), só a forma; os mocks validam com ele. */
export const createCycleSchema = z
  .strictObject({
    id: z.uuid().optional(),
    reference_month: isoDate.refine((v) => v.endsWith('-01'), t('validation.date')),
    start_date: isoDate.optional(),
    end_date: isoDate.optional(),
    label: label.optional(),
    status: z.enum(['planned', 'open']).default('planned'),
    close_current: z.boolean().default(false),
    notes: notes.nullable().optional(),
  })
  .refine((c) => !c.start_date || !c.end_date || c.end_date >= c.start_date, {
    message: t('cycles.validation.endBeforeStart'),
    path: ['end_date'],
  });

/**
 * Formulário "Novo ciclo" (FE-031). O mês vem do `<input type="month">` (`YYYY-MM`).
 */
export const newCycleSchema = z
  .object({
    month: z.string().regex(/^\d{4}-\d{2}$/, t('cycles.validation.month')),
    start_date: isoDate,
    end_date: isoDate,
    label,
    make_current: z.boolean(),
  })
  .refine((v) => v.end_date >= v.start_date, {
    message: t('cycles.validation.endBeforeStart'),
    path: ['end_date'],
  });
export type NewCycleValues = z.input<typeof newCycleSchema>;
export type NewCycleData = z.output<typeof newCycleSchema>;

/** Corpo do `POST` com os valores explícitos do formulário. */
export function toCreateCycleBody(values: NewCycleData, closeCurrent: boolean): CreateCycleBody {
  return {
    reference_month: `${values.month}-01`,
    start_date: values.start_date,
    end_date: values.end_date,
    label: values.label,
    status: values.make_current ? 'open' : 'planned',
    close_current: values.make_current && closeCurrent,
  };
}

/** Formulário "Editar ciclo" (FE-030): datas como `YYYY-MM-DD`, notas vazias viram `null`. */
export const editCycleSchema = z
  .object({ label, notes, start_date: isoDate, end_date: isoDate })
  .refine((v) => v.end_date >= v.start_date, {
    message: t('cycles.validation.endBeforeStart'),
    path: ['end_date'],
  });
export type EditCycleValues = z.input<typeof editCycleSchema>;
export type EditCycleData = z.output<typeof editCycleSchema>;

export const editCycleDefaults = (cycle: Cycle): EditCycleValues => ({
  label: cycle.label,
  notes: cycle.notes ?? '',
  start_date: cycle.start_date,
  end_date: cycle.end_date,
});

/**
 * Só o que mudou. Ciclo fechado nunca manda datas (o servidor recusaria com `409 CYCLE_CLOSED`).
 */
export function cycleChanges(cycle: Cycle, values: EditCycleData): UpdateCycleBody {
  const body: UpdateCycleBody = {};
  if (values.label !== cycle.label) body.label = values.label;
  const notesValue = values.notes.trim() === '' ? null : values.notes;
  if (notesValue !== cycle.notes) body.notes = notesValue;
  if (cycle.status !== 'closed') {
    if (values.start_date !== cycle.start_date) body.start_date = values.start_date;
    if (values.end_date !== cycle.end_date) body.end_date = values.end_date;
  }
  return body;
}
