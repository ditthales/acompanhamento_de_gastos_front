/** Tipos gerados do `openapi.json` do backend (#43). */
import type { components } from '@/api/types';

type Schemas = components['schemas'];

/** Meta ou reserva, com saldo e previsão calculados pela API (BE-124). */
export type Goal = Schemas['Goal'];
export type GoalList = Schemas['GoalList'];

/** Aporte (+) ou retirada (−) de uma reserva (BE-125). */
export type GoalMovement = Schemas['GoalMovement'];
export type GoalMovementList = Schemas['GoalMovementList'];

/** Resposta de `POST {ws}/goals/{id}/movements` (BE-125). */
export type CreatedGoalMovement = Schemas['CreateGoalMovementResult'];

/** Resposta de `PUT {ws}/cycles/{id}/goals/{goalId}/plan` (BE-126). */
export type GoalPlan = Schemas['GoalPlan'];
