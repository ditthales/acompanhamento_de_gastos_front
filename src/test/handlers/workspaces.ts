import { http, HttpResponse, type RequestHandler } from 'msw';
import type { WorkspaceDetail } from '@/features/workspace/api';
import { createWorkspaceSchema, updateWorkspaceSchema } from '@/features/workspace/schemas';
import { z } from '@/lib/zod';
import { db, membership, workspacesOf } from '../db';
import { makePerson, nextId } from '../factories';
import {
  access,
  apiUrl,
  businessRule,
  created,
  errorResponse,
  noContent,
  parseBody,
  userFromRequest,
  wsUrl,
} from './shared';

const MAX_WORKSPACES = 10;
const patchWorkspaceSchema = updateWorkspaceSchema
  .partial()
  .extend({ archived: z.literal(false).optional() });

const ownedBy = (userId: string) => workspacesOf(userId).filter((w) => w.role === 'owner');

/** Os espaços (BE-020 a BE-022): criar, arquivar e restaurar (BE-180). */
export const workspaceHandlers: RequestHandler[] = [
  http.get(apiUrl('/v1/workspaces'), ({ request }) => {
    const user = userFromRequest(request);
    if (!user) return errorResponse(401, 'UNAUTHENTICATED');
    const archived = new URL(request.url).searchParams.get('include_archived') === 'true';
    return HttpResponse.json({ items: workspacesOf(user.id, { archived }) });
  }),

  http.post(apiUrl('/v1/workspaces'), async ({ request }) => {
    const user = userFromRequest(request);
    if (!user) return errorResponse(401, 'UNAUTHENTICATED');
    const body = await parseBody(request, createWorkspaceSchema);
    if ('error' in body) return body.error;
    if (ownedBy(user.id).length >= MAX_WORKSPACES) return businessRule('too_many_workspaces');
    const ws = {
      id: nextId('workspace'),
      name: body.data.name,
      currency: 'BRL',
      created_at: new Date().toISOString(),
    };
    db.workspaces.push(ws);
    db.members.push({ workspace_id: ws.id, user_id: user.id, role: 'owner' });
    db.people.push({
      ...makePerson({ name: user.display_name, is_self: true }),
      workspace_id: ws.id,
    });
    return created(membership(ws, 'owner'), `/v1/workspaces/${ws.id}`);
  }),

  http.delete(wsUrl(), ({ request, params }) => {
    const auth = access(request, params.ws, 'owner', { evenArchived: true });
    if ('error' in auth) return auth.error;
    const ws = db.workspaces.find((w) => w.id === auth.ws)!;
    if (ws.archived_at) return noContent();
    if (ownedBy(auth.user.id).length === 1) return errorResponse(409, 'LAST_WORKSPACE');
    ws.archived_at = new Date().toISOString();
    db.agentGrants = db.agentGrants.filter((g) => g.workspace_id !== ws.id);
    return noContent();
  }),

  http.get(wsUrl(), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const ws = db.workspaces.find((w) => w.id === auth.ws)!;
    const mine = <T extends { workspace_id: string }>(rows: T[]) =>
      rows.filter((row) => row.workspace_id === ws.id);
    const body: WorkspaceDetail = {
      ...ws,
      archived_at: ws.archived_at ?? null,
      role: auth.role,
      self_person_name: mine(db.people).find((p) => p.is_self)?.name ?? null,
      accounts_count: mine(db.accounts).filter((a) => !a.archived_at).length,
      people_count: mine(db.people).filter((p) => !p.archived_at && !p.is_self).length,
      cycles_count: mine(db.cycles).length,
      open_cycle_id: mine(db.cycles).find((c) => c.status === 'open')?.id ?? null,
    };
    return HttpResponse.json(body);
  }),

  http.patch(wsUrl(), async ({ request, params }) => {
    const auth = access(request, params.ws, 'owner', { evenArchived: true });
    if ('error' in auth) return auth.error;
    const body = await parseBody(request, patchWorkspaceSchema);
    if ('error' in body) return body.error;
    const ws = db.workspaces.find((w) => w.id === auth.ws)!;
    const { name, archived } = body.data;
    if (archived === false) ws.archived_at = null;
    if (ws.archived_at) return errorResponse(409, 'WORKSPACE_ARCHIVED');
    if (name !== undefined) ws.name = name;
    return HttpResponse.json(membership(ws, auth.role));
  }),

  // BE-149: o conteúdo é só um exemplo; o nome do arquivo é o do contrato.
  http.get(wsUrl('/export'), ({ request, params }) => {
    const auth = access(request, params.ws, 'owner');
    if ('error' in auth) return auth.error;
    const csv = new URL(request.url).searchParams.get('format') === 'csv';
    const body = csv ? '\uFEFFData;Descrição;Valor\r\n' : JSON.stringify({ schema_version: 1 });
    return new HttpResponse(body, {
      headers: {
        'Content-Type': csv ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="gastos-casa-2026-12-22.${csv ? 'csv' : 'json'}"`,
      },
    });
  }),
];
