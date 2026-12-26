/** Tipos gerados do `openapi.json` do backend (`npm run api:types`, #43). */
import type { components } from '@/api/types';

/** Um acesso de agente a este espaço (BE-162): token criado à mão ou autorizado por OAuth. */
export type AgentGrant = components['schemas']['AgentGrant'];
/** Só a resposta da criação traz o token. */
export type CreatedAgentGrant = components['schemas']['CreatedAgentGrant'];
export type AgentGrantList = { items: AgentGrant[] };
