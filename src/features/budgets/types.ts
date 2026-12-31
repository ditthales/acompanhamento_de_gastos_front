/** Tipos gerados do `openapi.json` do backend (#43). */
import type { components } from '@/api/types';

type Schemas = components['schemas'];

/** `GET {ws}/budgets` (BE-121): os limites padrão ou, com `cycle_id`, os próprios do ciclo. */
export type BudgetList = Schemas['BudgetList'];
export type BudgetItem = BudgetList['items'][number];

/** Resposta de `PUT {ws}/budgets/{categoryId}` (BE-121). */
export type Budget = Schemas['Budget'];

/** `GET {ws}/cycles/{id}/budgets` (BE-122): gasto contra limite no ciclo. */
export type CycleBudgets = Schemas['CycleBudgets'];
export type CycleBudget = CycleBudgets['items'][number];

/**
 * O orçamento geral (D-057 do backend), sem categoria: nas respostas é `category_id: null`; nos endereços da
 * API e aqui na tela, este nome no lugar do id.
 */
export const GENERAL_BUDGET = 'general';

export const budgetId = (categoryId: string | null): string => categoryId ?? GENERAL_BUDGET;
