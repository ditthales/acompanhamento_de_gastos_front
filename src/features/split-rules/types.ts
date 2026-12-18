/**
 * Tipos gerados do `openapi.json` do backend (`npm run api:types`, #43). Não escreva à mão os
 * campos daqui: copie o `openapi.json` novo e gere de novo.
 */
import type { components } from '@/api/types';

type Schemas = components['schemas'];

/** Objeto Regra (BE-040). */
export type SplitRule = Schemas['SplitRule'];

export type SplitMethod = SplitRule['method'];

export type SplitParticipant = Schemas['SplitRuleParticipant'];
