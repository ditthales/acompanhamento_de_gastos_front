/**
 * Tipos gerados do `openapi.json` do backend (`npm run api:types`, #43). Não escreva à mão os
 * campos daqui: copie o `openapi.json` novo e gere de novo.
 */
import type { components } from '@/api/types';

type Schemas = components['schemas'];

/** Objeto Ciclo (BE-050). */
export type Cycle = Schemas['Cycle'];

/** `planned` = aba `(s)` ou ciclo reaberto; `open` = aba `(a)`, no máximo um; `closed` = fechado. */
export type CycleStatus = Cycle['status'];

/** `GET {ws}/cycles/{id}` (BE-053): o ciclo e os vizinhos pelo `reference_month`. */
export type CycleDetail = Schemas['CycleDetail'];

/** `GET {ws}/cycles` (BE-050), mais novo primeiro. */
export type CycleList = Schemas['CycleList'];

/** `GET {ws}/cycles/suggest` (BE-051). */
export type CycleSuggestion = Schemas['CycleSuggestion'];

/** Corpo de `POST {ws}/cycles` e resposta `201` (BE-052). */
export type CreateCycleBody = Schemas['CreateCycle'];
export type CreatedCycle = Schemas['CreatedCycle'];

/** Corpo de `PATCH {ws}/cycles/{id}` e resposta com `transactions_outside_range` (BE-054). */
export type UpdateCycleBody = Schemas['UpdateCycle'];
export type UpdatedCycle = Schemas['UpdatedCycle'];

/** Corpo de `POST …/open` (BE-055) e resposta de `close` (BE-056), com os pendentes. */
export type OpenCycleBody = Schemas['OpenCycle'];
export type ClosedCycle = Schemas['ClosedCycle'];
/** O que passa para o ciclo seguinte: o saldo de uma pessoa ou o resto de uma fatura (FE-082). */
export type CycleCarryover = Schemas['CycleCarryover'];
export type PendingItem = Schemas['PendingItem'];

/** `GET {ws}/cycles/{id}/deletion-preview` (BE-179): o que não volta se o ciclo for excluído. */
export type CycleDeletionPreview = Schemas['CycleDeletionPreview'];

/** `GET {ws}/cycles/{id}/summary` (BE-058). */
export type CycleSummary = Schemas['CycleSummary'];
/** Saldo no banco do ciclo atual (BE-194). */
export type PutBankBalanceBody = Schemas['PutBankBalance'];
export type AdjustBankBalanceBody = Schemas['AdjustBankBalance'];

/** `GET {ws}/cycles/{id}/checklist` (BE-059). */
export type CycleChecklist = Schemas['CycleChecklist'];
export type ChecklistItem = CycleChecklist['expenses'][number];

/** `GET {ws}/cycles/{id}/category-totals` (BE-060). */
export type CategoryTotals = Schemas['CategoryTotals'];
export type CategoryTotal = Schemas['CategoryTotal'];

/** Fatura de um cartão num ciclo (BE-061) e corpo de `POST …/settle` (BE-062). */
export type Statement = Schemas['Statement'];
export type StatementList = Schemas['StatementList'];
export type SettleStatementBody = Schemas['SettleStatement'];
/** Fechar a fatura com a data e o valor reais, e a prévia (BE-197). */
export type CloseStatementBody = Schemas['CloseStatement'];
export type StatementClosePreview = Schemas['StatementClosePreview'];
/** Corpo de `PATCH {ws}/statements/{id}`: datas só neste ciclo (BE-157). */
export type UpdateStatementBody = Schemas['UpdateStatement'];
