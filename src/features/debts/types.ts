/** Tipos gerados do `openapi.json` do backend (BE-183). Positivo: eu devo. */
import type { components } from '@/api/types';

export type DebtList = components['schemas']['DebtList'];
export type Debt = components['schemas']['Debt'];
export type DebtDetail = components['schemas']['DebtDetail'];
export type DebtCycle = DebtDetail['cycles'][number];
export type DebtItem = NonNullable<DebtDetail['items']>[number];
