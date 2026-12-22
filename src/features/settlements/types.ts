/**
 * Tipos gerados do `openapi.json` do backend (`npm run api:types`, #43). Não escreva à mão os
 * campos daqui: copie o `openapi.json` novo e gere de novo.
 */
import type { components } from '@/api/types';

type Schemas = components['schemas'];

/** Objeto Acerto (BE-100). Positivo: a pessoa me pagou; negativo: eu paguei a ela. */
export type Settlement = Schemas['Settlement'];

/** `GET {ws}/settlements` (BE-100): página e cursor. */
export type SettlementList = Schemas['SettlementList'];

/** Resposta de `POST {ws}/settlements` (BE-101), com o saldo da pessoa no ciclo depois do acerto. */
export type CreatedSettlement = Schemas['CreateSettlementResult'];

/** O combinado com a pessoa no ciclo e o efeito dele (BE-114). */
export type Agreement = Schemas['Agreement'];

/** `GET {ws}/people/{id}/balances` (BE-103): o extrato da pessoa, com `detail` de um ciclo. */
export type PersonBalances = Schemas['PersonBalances'];

/** `GET {ws}/cycles/{id}/people-balances` (BE-104): quanto cada pessoa deve no ciclo. */
export type CyclePeopleBalances = Schemas['CyclePeopleBalances'];
