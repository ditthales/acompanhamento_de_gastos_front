import { http, HttpResponse, type RequestHandler } from 'msw';
import type { CycleDetail } from '@/features/cycles/types';
import { db, inWorkspace, unscoped } from '../db';
import { access, businessRule, notFound, wsUrl } from './shared';

/** Ciclos do workspace, mais novo primeiro (pelo `reference_month`). */
const newestFirst = (ws: string) =>
  inWorkspace(db.cycles, ws).sort((a, b) => b.reference_month.localeCompare(a.reference_month));

/**
 * Rotas de ciclo usadas até aqui: lista, detalhe com vizinhos e reabrir (BE-050, BE-053, BE-057).
 * As telas de ciclo (FE-030 a FE-032) acrescentam as demais.
 */
export const cycleHandlers: RequestHandler[] = [
  http.get(wsUrl('/cycles'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const limit = Number(new URL(request.url).searchParams.get('limit') ?? 24);
    return HttpResponse.json({ items: newestFirst(auth.ws).slice(0, limit) });
  }),

  http.get(wsUrl('/cycles/:id'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const sorted = newestFirst(auth.ws);
    const index = sorted.findIndex((c) => c.id === params.id);
    if (index < 0) return notFound();
    const body: CycleDetail = {
      ...sorted[index]!,
      previous_id: sorted[index + 1]?.id ?? null,
      next_id: sorted[index - 1]?.id ?? null,
    };
    return HttpResponse.json(body);
  }),

  http.post(wsUrl('/cycles/:id/reopen'), ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const cycle = db.cycles.find((c) => c.workspace_id === auth.ws && c.id === params.id);
    if (!cycle) return notFound();
    if (cycle.status !== 'closed') return businessRule('not_closed');
    cycle.status = 'planned';
    cycle.closed_at = null;
    return HttpResponse.json(unscoped(cycle));
  }),
];
