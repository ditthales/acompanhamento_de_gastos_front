import { http, HttpResponse, type RequestHandler } from 'msw';
import { db, inWorkspace } from '../db';
import { access, wsUrl } from './shared';

const bySortOrder = <T extends { sort_order: number }>(a: T, b: T) => a.sort_order - b.sort_order;
const includeArchived = (url: URL) => url.searchParams.get('include_archived') === 'true';

/**
 * Listas de cadastro que os componentes base usam (FE-006): contas (BE-030), categorias (BE-035) e
 * pessoas (BE-023), com os filtros de query. As telas de cadastro (M3) acrescentam o resto.
 */
export const registerHandlers: RequestHandler[] = [
  http.get(wsUrl('/accounts'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const url = new URL(request.url);
    const kinds = url.searchParams.getAll('kind');
    const items = inWorkspace(db.accounts, auth.ws)
      .filter((a) => includeArchived(url) || a.archived_at === null)
      .filter((a) => kinds.length === 0 || kinds.includes(a.kind))
      .sort(bySortOrder);
    return HttpResponse.json({ items });
  }),

  http.get(wsUrl('/categories'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const url = new URL(request.url);
    const scope = url.searchParams.get('scope');
    const items = inWorkspace(db.categories, auth.ws)
      .filter((c) => includeArchived(url) || c.archived_at === null)
      .filter((c) => !scope || c.scope === scope || c.scope === 'both')
      .sort(bySortOrder);
    return HttpResponse.json({ items });
  }),

  http.get(wsUrl('/people'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const url = new URL(request.url);
    // "Eu" primeiro, depois por nome. O saldo de verdade chega com o extrato (FE-070).
    const items = inWorkspace(db.people, auth.ws)
      .filter((p) => includeArchived(url) || p.archived_at === null)
      .sort(
        (a, b) => Number(b.is_self) - Number(a.is_self) || a.name.localeCompare(b.name, 'pt-BR'),
      )
      .map((p) => ({ ...p, balance_cents: p.balance_cents ?? 0 }));
    return HttpResponse.json({ items });
  }),
];
