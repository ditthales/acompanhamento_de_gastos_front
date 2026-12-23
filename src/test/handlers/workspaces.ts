import { http, HttpResponse, type RequestHandler } from 'msw';
import type { WorkspaceDetail } from '@/features/workspace/api';
import { updateWorkspaceSchema } from '@/features/workspace/schemas';
import { db, workspacesOf } from '../db';
import { access, apiUrl, errorResponse, parseBody, userFromRequest, wsUrl } from './shared';

/** `GET /v1/workspaces`, `GET {ws}` e `PATCH {ws}` (BE-020 a BE-022). */
export const workspaceHandlers: RequestHandler[] = [
  http.get(apiUrl('/v1/workspaces'), ({ request }) => {
    const user = userFromRequest(request);
    if (!user) return errorResponse(401, 'UNAUTHENTICATED');
    return HttpResponse.json({ items: workspacesOf(user.id) });
  }),

  http.get(wsUrl(), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const ws = db.workspaces.find((w) => w.id === auth.ws)!;
    const mine = <T extends { workspace_id: string }>(rows: T[]) =>
      rows.filter((row) => row.workspace_id === ws.id);
    const body: WorkspaceDetail = {
      ...ws,
      role: auth.role,
      accounts_count: mine(db.accounts).filter((a) => !a.archived_at).length,
      people_count: mine(db.people).filter((p) => !p.archived_at && !p.is_self).length,
      cycles_count: mine(db.cycles).length,
      open_cycle_id: mine(db.cycles).find((c) => c.status === 'open')?.id ?? null,
    };
    return HttpResponse.json(body);
  }),

  http.patch(wsUrl(), async ({ request, params }) => {
    const auth = access(request, params.ws, 'owner');
    if ('error' in auth) return auth.error;
    const body = await parseBody(request, updateWorkspaceSchema);
    if ('error' in body) return body.error;
    const ws = db.workspaces.find((w) => w.id === auth.ws)!;
    ws.name = body.data.name;
    return HttpResponse.json({ id: ws.id, name: ws.name, currency: ws.currency, role: auth.role });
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
