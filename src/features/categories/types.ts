/**
 * Tipos gerados do `openapi.json` do backend (`npm run api:types`, #43). Não escreva à mão os
 * campos daqui: copie o `openapi.json` novo e gere de novo.
 */
import type { components } from '@/api/types';

type Schemas = components['schemas'];

/** Objeto Categoria (BE-035). */
export type Category = Schemas['Category'];

/** `GET {ws}/categories` (BE-035). */
export type CategoryList = Schemas['CategoryList'];

export type CategoryScope = Category['scope'];
