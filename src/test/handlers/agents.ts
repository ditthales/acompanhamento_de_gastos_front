import { http, HttpResponse, type RequestHandler } from 'msw';
import { createAgentGrantSchema } from '@/features/agents/schemas';
import type { AgentGrant } from '@/features/agents/types';
import { db, inWorkspace } from '../db';
import { nextId } from '../factories';
import {
  access,
  businessRule,
  created,
  noContent,
  notFound,
  now,
  parseBody,
  wsUrl,
} from './shared';

/** Máximo de acessos ativos por pessoa e espaço (BE-162). */
const MAX_ACTIVE = 10;

/** Acessos de agentes de IA (BE-162). Cada um vê e revoga os seus; o dono, os de todos. */
export const agentHandlers: RequestHandler[] = [
  http.get(wsUrl('/agent-grants'), ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const items = inWorkspace(db.agentGrants, auth.ws)
      .filter((g) => auth.role === 'owner' || g.user_id === auth.user.id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    return HttpResponse.json({ items });
  }),

  http.post(wsUrl('/agent-grants'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const body = await parseBody(request, createAgentGrantSchema);
    if ('error' in body) return body.error;
    const active = inWorkspace(db.agentGrants, auth.ws).filter(
      (g) => g.user_id === auth.user.id && g.expires_at > now(),
    );
    if (active.length >= MAX_ACTIVE) return businessRule('too_many_agent_grants');
    const grant: AgentGrant = {
      id: nextId('agentGrant'),
      kind: 'token',
      name: body.data.name,
      scopes: ['finance:read'],
      user_id: auth.user.id,
      user_name: auth.user.display_name,
      created_at: now(),
      expires_at: new Date(Date.now() + body.data.expires_in_days * 86_400_000).toISOString(),
      last_used_at: null,
    };
    db.agentGrants.push({ ...grant, workspace_id: auth.ws });
    return created(
      { ...grant, token: `agt_EXEMPLO-nao-e-um-token-de-verdade-${grant.id.slice(-10)}` },
      `/v1/workspaces/${auth.ws}/agent-grants/${grant.id}`,
    );
  }),

  http.delete(wsUrl('/agent-grants/:id'), ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const index = db.agentGrants.findIndex(
      (g) =>
        g.id === params.id &&
        g.workspace_id === auth.ws &&
        (auth.role === 'owner' || g.user_id === auth.user.id),
    );
    if (index === -1) return notFound();
    db.agentGrants.splice(index, 1);
    return noContent();
  }),
];
