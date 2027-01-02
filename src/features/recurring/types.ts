/**
 * Tipos gerados do `openapi.json` do backend (`npm run api:types`, #43). Não escreva à mão os
 * campos daqui: copie o `openapi.json` novo e gere de novo.
 */
import type { components } from '@/api/types';

type Schemas = components['schemas'];

/** Objeto Modelo (BE-090). */
export type RecurringTemplate = Schemas['RecurringTemplate'];

/** `GET {ws}/recurring-templates` (BE-090): modelos e as somas mensais dos ativos. */
export type RecurringTemplateList = Schemas['RecurringTemplateList'];

/** `GET {ws}/recurring-templates/renewals` (BE-223): as despesas não mensais perto de renovar. */
export type RenewalList = Schemas['RecurringRenewals'];
export type Renewal = RenewalList['items'][number];

/** Resposta de `POST {ws}/recurring-templates` (BE-091). */
export type CreatedRecurringTemplate = Schemas['CreateRecurringTemplateResult'];

/** Resposta de `PATCH {ws}/recurring-templates/{id}` (BE-092). */
export type UpdatedRecurringTemplate = Schemas['UpdateRecurringTemplateResult'];
