/**
 * Tipos gerados do `openapi.json` do backend (`npm run api:types`, #43). Não escreva à mão os
 * campos daqui: copie o `openapi.json` novo e gere de novo.
 */
import type { components } from '@/api/types';

type Schemas = components['schemas'];

/** Objeto Conta (BE-030). */
export type Account = Schemas['Account'];

/** `GET {ws}/accounts` (BE-030). */
export type AccountList = Schemas['AccountList'];

export type AccountKind = Account['kind'];
