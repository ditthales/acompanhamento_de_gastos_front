import { http, HttpResponse, type RequestHandler } from 'msw';
import type { OAuthConsentResult, OAuthRequest } from '@/features/agents/types';
import { z } from '@/lib/zod';
import { db, inWorkspace } from '../db';
import {
  access,
  apiUrl,
  businessRule,
  errorResponse,
  notFound,
  now,
  parseBody,
  userFromRequest,
} from './shared';

const consentSchema = z.strictObject({ request_id: z.uuid(), approve: z.boolean() });

const pending = (id: unknown) => db.oauthRequests.find((r) => r.id === id && r.expires_at > now());

/** Autorização de agentes por OAuth (BE-165): o pedido e a resposta, uma só por pedido. */
export const oauthHandlers: RequestHandler[] = [
  http.get(apiUrl('/v1/oauth/requests/:id'), ({ request, params }) => {
    if (!userFromRequest(request)) return errorResponse(401, 'UNAUTHENTICATED');
    const found = pending(params.id);
    if (!found) return notFound();
    const auth = access(request, found.workspace_id, 'editor');
    if ('error' in auth) return auth.error;
    const { id, name } = db.workspaces.find((w) => w.id === found.workspace_id)!;
    return HttpResponse.json({
      id: found.id,
      client_name: found.client_name,
      client_host: found.client_host,
      redirect_host: found.redirect_host,
      workspace: { id, name },
      scopes: found.scopes,
      idle_days: found.idle_days,
      expires_at: found.expires_at,
    } satisfies OAuthRequest);
  }),

  http.post(apiUrl('/v1/oauth/consent'), async ({ request }) => {
    const user = userFromRequest(request);
    if (!user) return errorResponse(401, 'UNAUTHENTICATED');
    const body = await parseBody(request, consentSchema);
    if ('error' in body) return body.error;
    const found = pending(body.data.request_id);
    if (!found) return notFound();
    if (body.data.approve) {
      // Recusar não exige acesso ao espaço: é o que resta a quem não tem.
      const auth = access(request, found.workspace_id, 'editor');
      if ('error' in auth) return auth.error;
      const active = inWorkspace(db.agentGrants, auth.ws).filter(
        (g) => g.user_id === user.id && g.expires_at > now(),
      );
      if (active.length >= 10) return businessRule('too_many_agent_grants');
    }
    db.oauthRequests = db.oauthRequests.filter((r) => r !== found);
    const url = new URL(found.redirect_uri);
    if (body.data.approve) url.searchParams.set('code', 'codigo-de-exemplo');
    else url.searchParams.set('error', 'access_denied');
    return HttpResponse.json({ redirect_to: url.href } satisfies OAuthConsentResult);
  }),
];
