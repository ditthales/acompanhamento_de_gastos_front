/**
 * Tipos gerados do `openapi.json` do backend (`npm run api:types`, #43). Não escreva à mão os
 * campos daqui: copie o `openapi.json` novo e gere de novo.
 */
import type { components } from '@/api/types';

type Schemas = components['schemas'];

/** Situação do plano num mês de referência (`installment_status()`). */
export type PlanStatus = Schemas['InstallmentPlanStatus'];

export type PlanState = PlanStatus['state'];
export type Responsibility = PlanStatus['responsibility'];

/** Objeto Plano (BE-080). */
export type InstallmentPlan = Schemas['InstallmentPlan'];

/** `GET {ws}/installment-plans` (BE-080): planos do mês de referência e os totais. */
export type InstallmentPlanList = Schemas['InstallmentPlanList'];

/** Plano com as parcelas (BE-082). */
export type InstallmentPlanDetail = Schemas['InstallmentPlanDetail'];

/** Uma parcela do plano (BE-082). */
export type PlanInstallment = Schemas['PlanInstallment'];

/** Resposta de `POST {ws}/installment-plans` (BE-081). */
export type CreatedInstallmentPlan = Schemas['CreateInstallmentPlanResult'];

/** Resposta de `PATCH {ws}/installment-plans/{id}` (BE-083). */
export type UpdatedInstallmentPlan = Schemas['UpdateInstallmentPlanResult'];

/** Resposta de `POST {ws}/installment-plans/{id}/cancel` (BE-084). */
export type CancelledInstallmentPlan = Schemas['CancelInstallmentPlanResult'];

/** `GET {ws}/installments/projection` (BE-085). */
export type InstallmentProjection = Schemas['InstallmentProjection'];

/** `GET {ws}/installments/by-account` (BE-086). */
export type InstallmentsByAccount = Schemas['InstallmentsByAccount'];
