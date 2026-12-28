/** Tipos gerados do `openapi.json` do backend (#43). */
import type { components } from '@/api/types';

type Schemas = components['schemas'];

/** Cartão pré-pago, com saldo e previsão da recarga calculados pela API (BE-204). */
export type PrepaidCard = Schemas['PrepaidCard'];
export type PrepaidCardList = Schemas['PrepaidCardList'];

/** O que entrou ou saiu de um cartão pré-pago (BE-204). */
export type PrepaidMovement = Schemas['PrepaidMovement'];
export type PrepaidMovementList = Schemas['PrepaidMovementList'];

/** Resposta de lançar, corrigir e conferir: o movimento e o cartão com o saldo novo. */
export type PrepaidMovementResult = Schemas['PrepaidMovementResult'];

/** O que uma pessoa ligada vê do cartão (BE-205). */
export type PrepaidCardShare = Schemas['PrepaidCardShare'];
export type PrepaidCardShareList = Schemas['PrepaidCardShareList'];
