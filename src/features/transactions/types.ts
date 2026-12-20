/**
 * Tipos gerados do `openapi.json` do backend (`npm run api:types`, #43). Não escreva à mão os
 * campos daqui: copie o `openapi.json` novo e gere de novo.
 */
import type { components } from '@/api/types';

type Schemas = components['schemas'];

/** Objeto Lançamento (BE-070). */
export type Transaction = Schemas['Transaction'];

export type TransactionType = Transaction['type'];

/** Parte de outra pessoa num lançamento. A minha é `my_amount_cents`. */
export type TransactionShare = Schemas['Share'];

/** `GET {ws}/transactions/{id}` (BE-072): o lançamento e o resumo do parcelamento, se houver. */
export type TransactionDetail = Schemas['TransactionDetail'];

/** `GET {ws}/transactions` (BE-070): página, cursor e totais do filtro inteiro. */
export type TransactionList = Schemas['TransactionList'];

export type TransactionTotals = Omit<TransactionList['totals'], 'by_account'>;

/** Corpos de `PATCH {ws}/transactions/{id}` (BE-073) e `POST …/settle` (BE-075). */
export type UpdateTransactionBody = Schemas['UpdateTransaction'];
export type SettleTransactionBody = Schemas['SettleTransaction'];
