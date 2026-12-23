import { z } from '@/lib/zod';
import { t } from '@/i18n/pt-BR';
import type { Category, CategoryScope } from './types';

/**
 * Categorias (FE-021). Dois níveis: os corpos da API (`POST`/`PATCH`, BE-036 e BE-037), que os
 * mocks (FE-007) usam para validar, e o formulário da tela, que vira um desses corpos.
 */

export const CATEGORY_SCOPES = ['expense', 'income', 'both'] as const satisfies CategoryScope[];

/** Cores sugeridas: as da formatação condicional da planilha (categorias padrão) e mais algumas. */
export const CATEGORY_SWATCHES = [
  '#E06666',
  '#F6B26B',
  '#FFD966',
  '#93C47D',
  '#76A5AF',
  '#6FA8DC',
  '#8E7CC3',
  '#C27BA0',
  '#A64D79',
  '#CC0000',
  '#45818E',
  '#999999',
];

const HEX = /^#[0-9a-fA-F]{6}$/;
/** 1 a 8 letras ou dígitos (BE-036); o servidor grava em maiúsculas. */
export const CODE = /^[A-Za-z0-9]{1,8}$/;

const fields = {
  name: z
    .string()
    .trim()
    .min(1, t('validation.categoryName'))
    .max(40, t('validation.categoryName')),
  code: z
    .string()
    .regex(CODE, t('validation.categoryCode'))
    .transform((s) => s.toUpperCase())
    .nullable()
    .optional(),
  scope: z.enum(CATEGORY_SCOPES).optional(),
  color: z.string().regex(HEX, t('validation.color')).nullable().optional(),
  parent_id: z.uuid().nullable().optional(),
  sort_order: z.number().int().optional(),
};

/** Corpo de `POST {ws}/categories` (BE-036). */
export const createCategorySchema = z.strictObject({ id: z.uuid().optional(), ...fields });
export type CreateCategoryBody = z.input<typeof createCategorySchema>;

/** Corpo de `PATCH {ws}/categories/{id}` (BE-037): tudo opcional; `archived: false` desarquiva. */
export const updateCategorySchema = z.strictObject({
  ...fields,
  name: fields.name.optional(),
  archived: z.literal(false).optional(),
});
export type UpdateCategoryBody = z.input<typeof updateCategorySchema>;

/**
 * Formulário da tela. Código vazio vira `null` (o código é opcional no backend). Com pai e
 * "Usar a cor de …" ligado, a cor vai `null` e a subcategoria herda a do pai.
 */
export const categoryFormSchema = z.object({
  name: fields.name,
  code: z
    .string()
    .trim()
    .refine((v) => v === '' || CODE.test(v), t('validation.categoryCode')),
  scope: z.enum(CATEGORY_SCOPES),
  parent_id: z.string(),
  inherit_color: z.boolean(),
  color: z
    .string()
    .trim()
    .refine((v) => v === '' || HEX.test(v), t('validation.color')),
});
export type CategoryFormValues = z.input<typeof categoryFormSchema>;
export type CategoryFormData = z.output<typeof categoryFormSchema>;

/**
 * A subcategoria usa a cor do pai? A API não diz (devolve a cor resolvida, BE-036); a melhor
 * pista é a cor ser igual à do pai.
 */
export function inheritsColor(category: Category, parent: Category | undefined): boolean {
  return (
    !!parent &&
    category.parent_id === parent.id &&
    (category.color === null || category.color.toUpperCase() === parent.color?.toUpperCase())
  );
}

/** Valores iniciais: vazio (nova categoria) ou a categoria a editar. */
export function categoryFormDefaults(
  category?: Category | null,
  parent?: Category,
): CategoryFormValues {
  const inherit = category ? inheritsColor(category, parent) : true;
  return {
    name: category?.name ?? '',
    code: category?.code ?? '',
    scope: category?.scope ?? 'expense',
    parent_id: category?.parent_id ?? '',
    inherit_color: inherit,
    color: inherit ? '' : (category?.color?.toUpperCase() ?? ''),
  };
}

type CategoryFields = Required<
  Pick<CreateCategoryBody, 'name' | 'code' | 'scope' | 'color' | 'parent_id'>
>;

/** Formulário → campos da API. */
export function toCategoryFields(v: CategoryFormData): CategoryFields {
  const parent = v.parent_id === '' ? null : v.parent_id;
  return {
    name: v.name,
    code: v.code === '' ? null : v.code.toUpperCase(),
    scope: v.scope,
    parent_id: parent,
    color: (parent && v.inherit_color) || v.color === '' ? null : v.color.toUpperCase(),
  };
}

/**
 * Só o que mudou em relação à categoria (corpo do `PATCH`). Vazio: nada a salvar. A cor atual
 * conta como `null` quando é herdada do pai.
 */
export function categoryChanges(
  category: Category,
  parent: Category | undefined,
  v: CategoryFormData,
): UpdateCategoryBody {
  const next = toCategoryFields(v);
  const current: CategoryFields = {
    name: category.name,
    code: category.code,
    scope: category.scope,
    parent_id: category.parent_id,
    color: inheritsColor(category, parent) ? null : (category.color?.toUpperCase() ?? null),
  };
  const body: Record<string, unknown> = {};
  for (const key of Object.keys(next) as (keyof CategoryFields)[]) {
    if (next[key] !== current[key]) body[key] = next[key];
  }
  return body;
}
