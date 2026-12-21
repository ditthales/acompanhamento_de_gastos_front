/**
 * Tipos gerados do `openapi.json` do backend (`npm run api:types`, #43). Não escreva à mão os
 * campos daqui: copie o `openapi.json` novo e gere de novo.
 */
import type { components } from '@/api/types';

type Schemas = components['schemas'];

/** Objeto Regra (BE-040). */
export type SplitRule = Schemas['SplitRule'];

/** `GET {ws}/split-rules` (BE-040). */
export type SplitRuleList = Schemas['SplitRuleList'];

export type SplitMethod = SplitRule['method'];

export type SplitParticipant = Schemas['SplitRuleParticipant'];

/** Regra com o uso (BE-042): parcelamentos e recorrentes ativos. */
export type SplitRuleDetail = Schemas['SplitRuleDetail'];

/** Regra editada (BE-043), com `reapplied_transactions` quando reaplicou. */
export type UpdatedSplitRule = Schemas['UpdatedSplitRule'];

/** Pré-visualização do servidor (BE-045). */
export type SplitPreview = Schemas['SplitPreview'];
