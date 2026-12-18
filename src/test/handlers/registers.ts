import { http, HttpResponse, type RequestHandler } from 'msw';
import { createAccountSchema, updateAccountSchema } from '@/features/accounts/schemas';
import type { Account } from '@/features/accounts/types';
import { addMonths, clampDay, parseIsoDate, toIsoDate } from '@/lib/dates';
import { db, inWorkspace, unscoped } from '../db';
import { makeStatement } from '../factories';
import {
  access,
  businessRule,
  created,
  errorResponse,
  noContent,
  notFound,
  now,
  parseBody,
  wsUrl,
} from './shared';

const bySortOrder = <T extends { sort_order: number }>(a: T, b: T) => a.sort_order - b.sort_order;
const includeArchived = (url: URL) => url.searchParams.get('include_archived') === 'true';

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** `409 DUPLICATE_NAME` no campo `name`, como o backend traduz o índice único. */
const duplicateName = () =>
  errorResponse(409, 'DUPLICATE_NAME', [{ field: 'name', issue: 'taken' }]);

/** Outra conta ativa do workspace com o mesmo nome (sem diferenciar maiúsculas). */
const nameTaken = (ws: string, name: string, except?: string) =>
  db.accounts.some(
    (a) =>
      a.workspace_id === ws && a.id !== except && a.archived_at === null && sameName(a.name, name),
  );

/** Dia `day` do mês seguinte ao de referência, limitado ao fim do mês. */
const dayAfter = (referenceMonth: string, day: number) => {
  const { year, month } = parseIsoDate(addMonths(referenceMonth, 1));
  return toIsoDate({ year, month, day: clampDay(year, month, day) });
};

/**
 * Cartão novo (ou que virou cartão) ganha fatura vazia em cada ciclo `open`/`planned` (BE-031):
 * assim aparece no checklist. As datas são simplificadas: dias do mês seguinte ao de referência.
 */
function createStatements(ws: string, account: Account) {
  for (const cycle of db.cycles.filter(
    (c) => c.workspace_id === ws && (c.status === 'open' || c.status === 'planned'),
  )) {
    if (db.statements.some((s) => s.cycle_id === cycle.id && s.account_id === account.id)) continue;
    db.statements.push({
      ...makeStatement({
        account_id: account.id,
        account_name: account.name,
        closing_date: dayAfter(cycle.reference_month, account.closing_day ?? account.due_day ?? 1),
        due_date: dayAfter(cycle.reference_month, account.due_day ?? 1),
      }),
      cycle_id: cycle.id,
      workspace_id: ws,
    });
  }
}

/** Faturas de ciclos não fechados sem lançamentos (somem quando a conta deixa de ser cartão). */
function dropEmptyStatements(ws: string, accountId: string, statuses: string[]) {
  db.statements = db.statements.filter((s) => {
    if (s.workspace_id !== ws || s.account_id !== accountId) return true;
    const cycle = db.cycles.find((c) => c.id === s.cycle_id);
    return !(cycle && statuses.includes(cycle.status) && s.transactions_count === 0);
  });
}

/** Contas (BE-030 a BE-034): lista, criar, editar/restaurar e arquivar. */
const accountHandlers: RequestHandler[] = [
  http.post(wsUrl('/accounts'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const body = await parseBody(request, createAccountSchema);
    if ('error' in body) return body.error;
    const { id, ...fields } = body.data;
    if (id && db.accounts.some((a) => a.id === id)) {
      return errorResponse(409, 'DUPLICATE_ID', [{ field: 'id', issue: 'taken' }]);
    }
    if (nameTaken(auth.ws, fields.name)) return duplicateName();
    const account: Account = {
      id: id ?? crypto.randomUUID(),
      name: fields.name,
      kind: fields.kind,
      institution: fields.institution ?? null,
      closing_day: fields.closing_day ?? null,
      due_day: fields.due_day ?? null,
      credit_limit_cents: fields.credit_limit_cents ?? null,
      color: fields.color ?? null,
      sort_order: fields.sort_order ?? 0,
      archived_at: null,
    };
    db.accounts.push({ ...account, workspace_id: auth.ws });
    if (account.kind === 'credit_card') createStatements(auth.ws, account);
    return created(account, `/v1/workspaces/${auth.ws}/accounts/${account.id}`);
  }),

  http.patch(wsUrl('/accounts/:id'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const row = db.accounts.find((a) => a.workspace_id === auth.ws && a.id === params.id);
    if (!row) return notFound();
    const body = await parseBody(request, updateAccountSchema);
    if ('error' in body) return body.error;
    const { archived, ...fields } = body.data;

    const kind = fields.kind ?? row.kind;
    const dueDay = fields.due_day !== undefined ? fields.due_day : row.due_day;
    if (kind === 'credit_card' && dueDay == null) {
      return errorResponse(400, 'VALIDATION_ERROR', [
        { field: 'due_day', issue: 'required for credit_card' },
      ]);
    }
    const cardChanged =
      fields.kind !== undefined &&
      fields.kind !== row.kind &&
      (row.kind === 'credit_card' || fields.kind === 'credit_card');
    if (cardChanged && db.transactions.some((t) => t.account_id === row.id)) {
      return businessRule('account_has_transactions');
    }
    const name = fields.name ?? row.name;
    const willBeActive = archived === false || row.archived_at === null;
    if (willBeActive && (fields.name !== undefined || archived === false)) {
      if (nameTaken(auth.ws, name, row.id)) return duplicateName();
    }

    Object.assign(row, fields, archived === false ? { archived_at: null } : {});
    if (cardChanged) {
      if (row.kind === 'credit_card') createStatements(auth.ws, row);
      else dropEmptyStatements(auth.ws, row.id, ['open', 'planned']);
    }
    return HttpResponse.json(unscoped<Account>(row));
  }),

  http.delete(wsUrl('/accounts/:id'), ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const row = db.accounts.find((a) => a.workspace_id === auth.ws && a.id === params.id);
    if (!row) return notFound();
    if (row.archived_at) return noContent();
    const plans = db.plans
      .filter(
        (p) =>
          p.workspace_id === auth.ws &&
          p.account_id === row.id &&
          p.cancelled_at === null &&
          p.status.remaining > 0,
      )
      .map((p) => p.id);
    if (plans.length) {
      return businessRule('account_has_active_installments', { installment_plan_ids: plans });
    }
    const recurring = db.recurring
      .filter(
        (r) => r.workspace_id === auth.ws && r.account_id === row.id && r.archived_at === null,
      )
      .map((r) => r.id);
    if (recurring.length) {
      return businessRule('account_has_active_recurring', { recurring_template_ids: recurring });
    }
    dropEmptyStatements(auth.ws, row.id, ['planned']);
    row.archived_at = now();
    return noContent();
  }),
];

/**
 * Listas de cadastro que os componentes base usam (FE-006): contas (BE-030), categorias (BE-035) e
 * pessoas (BE-023), com os filtros de query. As telas de cadastro (M3) acrescentam o resto.
 */
export const registerHandlers: RequestHandler[] = [
  ...accountHandlers,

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

  // Só as listas, para dar nome aos bloqueios de arquivamento (FE-020). As telas de prestações
  // (FE-060) e recorrentes (FE-024) completam.
  http.get(wsUrl('/installment-plans'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    return HttpResponse.json({ items: inWorkspace(db.plans, auth.ws) });
  }),

  http.get(wsUrl('/recurring-templates'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const url = new URL(request.url);
    const items = inWorkspace(db.recurring, auth.ws).filter(
      (r) => includeArchived(url) || r.archived_at === null,
    );
    return HttpResponse.json({ items });
  }),
];
