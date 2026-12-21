/**
 * Tipos gerados do `openapi.json` do backend (`npm run api:types`, #43). Não escreva à mão os
 * campos daqui: copie o `openapi.json` novo e gere de novo.
 */
import type { components } from '@/api/types';

type Schemas = components['schemas'];

/**
 * Pessoa (BE-023). `balance_cents` só vem na lista (`PersonListItem`): positivo, ela me deve;
 * negativo, eu devo.
 */
export type Person = Schemas['Person'] & Partial<Pick<Schemas['PersonListItem'], 'balance_cents'>>;

/** `GET {ws}/people` (BE-023): cada pessoa com o saldo total. */
export type PersonList = Schemas['PersonList'];
