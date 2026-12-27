import type { components } from '@/api/types';

type Schemas = components['schemas'];
/** Uma chave de acesso da pessoa (BE-203). Nada do que o aparelho guarda vem aqui. */
export type Passkey = Schemas['Passkey'];
export type PasskeyCreationOptions = Schemas['PasskeyCreationOptions'];
export type PasskeyRequestOptions = Schemas['PasskeyRequestOptions'];
