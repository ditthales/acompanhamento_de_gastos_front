/** Tipos gerados do `openapi.json` do backend (`npm run api:types`, #43). */
import type { components } from '@/api/types';

/** Tudo o que uma requisição mudou (BE-170). */
export type AuditEvent = components['schemas']['AuditEvent'];
/** Uma linha criada, alterada ou apagada. Numa alteração, só os campos que mudaram. */
export type AuditChange = components['schemas']['AuditChange'];
export type AuditTable = AuditChange['table'];
export type AuditLog = components['schemas']['AuditLog'];
