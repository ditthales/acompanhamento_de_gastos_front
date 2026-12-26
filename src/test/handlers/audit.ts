import { http, HttpResponse, type RequestHandler } from 'msw';
import { todayIn } from '@/lib/dates';
import { db, inWorkspace } from '../db';
import { access, wsUrl } from './shared';

/**
 * Histórico de alterações (BE-170), só para o dono. Os filtros valem por alteração: o evento vem com as
 * que passam por eles. O cursor dos mocks é a posição do próximo evento.
 */
export const auditHandlers: RequestHandler[] = [
  http.get(wsUrl('/audit-log'), ({ request, params }) => {
    const auth = access(request, params.ws, 'owner');
    if ('error' in auth) return auth.error;
    const query = new URL(request.url).searchParams;
    const is = (key: string, value: string | undefined) =>
      !query.has(key) || query.get(key) === value;
    const tables = query.getAll('table');
    const events = inWorkspace(db.auditEvents, auth.ws)
      .filter((event) => {
        const day = todayIn(auth.user.timezone, new Date(event.at));
        return (
          is('source', event.source) &&
          is('user_id', event.user?.id) &&
          day >= (query.get('from') ?? '') &&
          day <= (query.get('to') ?? '9999')
        );
      })
      .map((event) => ({
        ...event,
        changes: event.changes.filter(
          (c) => is('row_id', c.row_id) && (tables.length === 0 || tables.includes(c.table)),
        ),
      }))
      .filter((event) => event.changes.length > 0);
    const limit = Number(query.get('limit') ?? 30);
    const start = Number(query.get('cursor') ?? 0);
    const end = start + limit;
    return HttpResponse.json({
      items: events.slice(start, end),
      next_cursor: end < events.length ? String(end) : null,
    });
  }),
];
