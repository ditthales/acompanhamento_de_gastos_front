/** Tipos gerados do `openapi.json` do backend (BE-183). Positivo: eu devo. */
import type { components } from '@/api/types';

export type DebtList = components['schemas']['DebtList'];
export type Debt = components['schemas']['Debt'];
export type DebtDetail = components['schemas']['DebtDetail'];
export type DebtCycle = DebtDetail['cycles'][number];
export type DebtItem = NonNullable<DebtDetail['items']>[number];

/** Cartões pré-pagos que a dona da conta me mostra (BE-205). */
export type SharedPrepaidCardList = components['schemas']['SharedPrepaidCardList'];
export type SharedPrepaidCard = SharedPrepaidCardList['items'][number];
export type SharedPrepaidMovementList = components['schemas']['SharedPrepaidMovementList'];
