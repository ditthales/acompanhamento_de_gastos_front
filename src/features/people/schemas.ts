import { z } from '@/lib/zod';
import { t } from '@/i18n/pt-BR';
import type { Person } from './types';

/**
 * Pessoas (FE-022). Dois níveis: os corpos da API (`POST`/`PATCH`, BE-024 e BE-025), que os
 * mocks (FE-007) usam para validar, e o formulário da tela, que vira um desses corpos.
 */

const fields = {
  name: z.string().trim().min(1, t('validation.personName')).max(60, t('validation.personName')),
  notes: z.string().max(500, t('validation.notes500')).nullable().optional(),
};

/** Corpo de `POST {ws}/people` (BE-024). `is_self` não é aceito. */
export const createPersonSchema = z.strictObject({ id: z.uuid().optional(), ...fields });
export type CreatePersonBody = z.input<typeof createPersonSchema>;

/** Corpo de `PATCH {ws}/people/{id}` (BE-025): tudo opcional; `archived: false` desarquiva. */
export const updatePersonSchema = z.strictObject({
  ...fields,
  name: fields.name.optional(),
  archived: z.literal(false).optional(),
});
export type UpdatePersonBody = z.input<typeof updatePersonSchema>;

/** Formulário da tela: notas vazias viram `null`. */
export const personFormSchema = z.object({
  name: fields.name,
  notes: z.string().trim().max(500, t('validation.notes500')),
});
export type PersonFormValues = z.input<typeof personFormSchema>;
export type PersonFormData = z.output<typeof personFormSchema>;

export function personFormDefaults(person?: Person | null): PersonFormValues {
  return { name: person?.name ?? '', notes: person?.notes ?? '' };
}

/** Formulário → campos da API. */
export function toPersonFields(v: PersonFormData): { name: string; notes: string | null } {
  return { name: v.name, notes: v.notes === '' ? null : v.notes };
}

/** Só o que mudou em relação à pessoa (corpo do `PATCH`). Vazio: nada a salvar. */
export function personChanges(person: Person, v: PersonFormData): UpdatePersonBody {
  const next = toPersonFields(v);
  const body: UpdatePersonBody = {};
  if (next.name !== person.name) body.name = next.name;
  if (next.notes !== (person.notes ?? null)) body.notes = next.notes;
  return body;
}
