import { http, HttpResponse, type RequestHandler } from 'msw';
import { defaultDates } from '@/features/cycles/lib/cycle-defaults';
import { createCycleSchema, updateCycleSchema } from '@/features/cycles/schemas';
import type {
  AdjustBankBalanceBody,
  ChecklistItem,
  ClosedCycle,
  CreatedCycle,
  CycleDeletionPreview,
  CycleDetail,
  CycleSuggestion,
  PendingItem,
  PutBankBalanceBody,
  UpdatedCycle,
  UpdateStatementBody,
  CloseStatementBody,
  StatementClosePreview,
} from '@/features/cycles/types';
import { db, inWorkspace, unscoped } from '../db';
import {
  carryIntoNew,
  carryTarget,
  closeAndCarry,
  pendingCarryovers,
  redirectCarriedInto,
  undoCarryOut,
} from '../carryovers';
import { makeCycle, nextId } from '../factories';
import { planNewCycle } from '../goal-plans';
import { addMonths, dayInCycle, todayIn } from '@/lib/dates';
import {
  bankBalance,
  categoryTotals,
  cyclePeopleBalances,
  checklistItems,
  checklistOrder,
  cycleStatements,
  cycleSummary,
  saveBankBalance,
} from './cycle-views';
import type { DueItems } from '@/features/dashboard/hooks/useDueItems';
import { createStatements, statementDates } from './registers';
import {
  access,
  businessRule,
  created,
  errorResponse,
  notFound,
  now,
  parseBody,
  wsUrl,
} from './shared';

type PendingKind = { item_kind: PendingItem['item_kind'] };

/** Ciclos do workspace, mais novo primeiro (pelo `reference_month`). */
const newestFirst = (ws: string) =>
  inWorkspace(db.cycles, ws).sort((a, b) => b.reference_month.localeCompare(a.reference_month));

/** Os intervalos `[a1, a2]` e `[b1, b2]` (datas ISO, inclusivas) se cruzam. */
const overlaps = (a1: string, a2: string, b1: string, b2: string) => a1 <= b2 && b1 <= a2;

/** As regras da data e as compras do lado errado do fechamento (BE-197), como no backend. */
function closePreview(ws: string, id: string, closedOn: string) {
  const statement = db.statements.find((s) => s.workspace_id === ws && s.id === id);
  if (!statement) return { error: notFound() };
  const cycle = db.cycles.find((c) => c.id === statement.cycle_id)!;
  const neighbor = (months: number) =>
    db.cycles.find(
      (c) =>
        c.workspace_id === ws && c.reference_month === addMonths(cycle.reference_month, months),
    );
  const previous = db.statements.find(
    (s) => s.cycle_id === neighbor(-1)?.id && s.account_id === statement.account_id,
  );
  const previousClosing = previous?.closed_on ?? previous?.closing_date;
  const issue =
    closedOn > todayIn('America/Sao_Paulo')
      ? 'must not be in the future'
      : statement.due_date && closedOn >= statement.due_date
        ? 'must be before due_date'
        : previousClosing && closedOn <= previousClosing
          ? 'must be after the previous statement closing'
          : null;
  if (issue) {
    return { error: errorResponse(400, 'VALIDATION_ERROR', [{ field: 'closed_on', issue }]) };
  }
  const next = neighbor(1);
  const canMove = next !== undefined && next.status !== 'closed';
  const purchases = (cycleId: string, wrong: (date: string) => boolean) =>
    inWorkspace(db.transactions, ws)
      .filter(
        (t) =>
          t.cycle_id === cycleId &&
          t.account_id === statement.account_id &&
          t.type === 'expense' &&
          !t.installment_plan_id &&
          !t.recurring_template_id &&
          wrong(t.occurred_on),
      )
      .sort((a, b) => a.occurred_on.localeCompare(b.occurred_on))
      .map(({ id, description, occurred_on, amount_cents }) => ({
        id,
        description,
        occurred_on,
        amount_cents,
        can_move: canMove,
      }));
  const leaving = purchases(cycle.id, (date) => date > closedOn);
  const entering = canMove ? purchases(next.id, (date) => date <= closedOn) : [];
  const projected = cycleStatements(ws, cycle.id).find((s) => s.id === id)!.projected_cents;
  const sum = (items: typeof leaving) =>
    items.reduce((total, i) => total + (i.can_move ? i.amount_cents : 0), 0);
  const preview: StatementClosePreview = {
    projected_cents: projected,
    projected_after_move_cents: projected - sum(leaving) + sum(entering),
    next_cycle: next ? { id: next.id, label: next.label } : null,
    leaving,
    entering,
  };
  return { statement, preview };
}

/**
 * Vencimentos pendentes do ciclo com as datas novas (BE-156), simplificado: faturas não pagas e sem
 * data ajustada, e recorrentes com dia que ainda estavam na data gerada. Devolve quantos mudaram.
 */
function realignDueDates(
  ws: string,
  before: { id: string; start_date: string; end_date: string },
  after: { start_date: string; end_date: string },
): number {
  if (before.start_date === after.start_date && before.end_date === after.end_date) return 0;
  let changed = 0;
  // As linhas do `db`, não as cópias de `inWorkspace`: aqui elas mudam.
  for (const s of db.statements) {
    if (
      s.workspace_id !== ws ||
      s.cycle_id !== before.id ||
      s.settled_at !== null ||
      s.custom_dates ||
      s.closed_on !== null
    )
      continue;
    const card = inWorkspace(db.accounts, ws).find((a) => a.id === s.account_id);
    if (!card?.due_day) continue;
    const { closing_date, due_date } = statementDates(after, card);
    if (due_date !== s.due_date) changed++;
    Object.assign(s, { closing_date, due_date });
  }
  for (const item of db.transactions) {
    if (
      item.workspace_id !== ws ||
      item.cycle_id !== before.id ||
      item.settled_at !== null ||
      item.custom_dates
    )
      continue;
    const day = inWorkspace(db.recurring, ws).find(
      (r) => r.id === item.recurring_template_id,
    )?.day_of_month;
    if (!day || item.due_date !== dayInCycle(before, day)) continue;
    const due = dayInCycle(after, day);
    if (due === item.due_date) continue;
    item.due_date = due;
    changed++;
  }
  return changed;
}

/** O saldo no banco só muda no ciclo atual (BE-194). Devolve o erro, ou `null` se é ele. */
function notCurrent(ws: string, id: unknown) {
  const cycle = db.cycles.find((c) => c.workspace_id === ws && c.id === id);
  if (!cycle) return notFound();
  if (cycle.status === 'closed') return errorResponse(409, 'CYCLE_CLOSED');
  return cycle.status === 'open' ? null : businessRule('not_open');
}

/**
 * Rotas de ciclo: lista (com `to` e `limit`), detalhe com vizinhos, edição, resumo e reabrir
 * (BE-050, BE-053, BE-054, BE-058, BE-057). As telas seguintes (FE-031, FE-032, FE-041, FE-042)
 * acrescentam as demais.
 */
export const cycleHandlers: RequestHandler[] = [
  http.get(wsUrl('/cycles'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const query = new URL(request.url).searchParams;
    const limit = Number(query.get('limit') ?? 24);
    const to = query.get('to');
    const from = query.get('from');
    const items = newestFirst(auth.ws)
      .filter((c) => (!to || c.reference_month <= to) && (!from || c.reference_month >= from))
      .slice(0, limit);
    return HttpResponse.json({ items });
  }),

  /**
   * Sugestão de ciclo (BE-051): o ciclo que contém a data; no cartão, depois do fechamento da
   * fatura dele nesse ciclo, o seguinte. Sem ciclo: `cycle: null` com o mês esperado.
   */
  http.get(wsUrl('/cycles/suggest'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const query = new URL(request.url).searchParams;
    const date = query.get('date') ?? '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return errorResponse(400, 'VALIDATION_ERROR', [{ field: 'date', issue: 'required' }]);
    }
    const cycles = inWorkspace(db.cycles, auth.ws);
    const base = cycles.find((c) => c.start_date <= date && date <= c.end_date);
    const ref = (c: { id: string; label: string; reference_month: string; status: string }) =>
      ({
        id: c.id,
        label: c.label,
        reference_month: c.reference_month,
        status: c.status,
      }) as CycleSuggestion['cycle'];
    if (!base) {
      const body: CycleSuggestion = {
        cycle: null,
        reference_month: `${date.slice(0, 7)}-01`,
        reason: 'no_cycle_for_date',
      };
      return HttpResponse.json(body);
    }
    const accountId = query.get('account_id');
    const card = inWorkspace(db.accounts, auth.ws).find(
      (a) => a.id === accountId && a.kind === 'credit_card',
    );
    const statement = card
      ? inWorkspace(db.statements, auth.ws).find(
          (s) => s.cycle_id === base.id && s.account_id === card.id,
        )
      : undefined;
    const closing = statement?.closed_on ?? statement?.closing_date;
    if (closing && date > closing) {
      const month = addMonths(base.reference_month, 1);
      const next = cycles.find((c) => c.reference_month === month);
      const body: CycleSuggestion = {
        cycle: next ? ref(next) : null,
        reference_month: month,
        reason: 'after_card_closing',
      };
      return HttpResponse.json(body);
    }
    const body: CycleSuggestion = {
      cycle: ref(base),
      reference_month: base.reference_month,
      reason: 'date_in_cycle',
    };
    return HttpResponse.json(body);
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

  /**
   * Novo ciclo (BE-052), simplificado: faturas para os cartões ativos e só a contagem de
   * recorrentes e parcelas do mês (os lançamentos deles não são criados nos mocks).
   */
  http.post(wsUrl('/cycles'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const parsed = await parseBody(request, createCycleSchema);
    if ('error' in parsed) return parsed.error;
    const body = parsed.data;
    const mine = db.cycles.filter((c) => c.workspace_id === auth.ws);
    const current = body.status === 'open' ? mine.find((c) => c.status === 'open') : undefined;
    if (body.status === 'open') {
      if (current && !body.close_current) {
        return errorResponse(409, 'OPEN_CYCLE_EXISTS', [
          { issue: 'open_cycle', cycle_id: current.id },
        ]);
      }
    }
    if (mine.some((c) => c.reference_month === body.reference_month)) {
      return errorResponse(409, 'REFERENCE_MONTH_TAKEN');
    }
    const defaults = defaultDates(mine, body.reference_month);
    const start = body.start_date ?? defaults.start_date;
    const end = body.end_date ?? defaults.end_date;
    if (mine.some((c) => overlaps(start, end, c.start_date, c.end_date))) {
      return errorResponse(409, 'CYCLE_OVERLAP');
    }
    const cycle = makeCycle({
      id: body.id ?? nextId('cycle'),
      label: body.label ?? defaults.label,
      reference_month: body.reference_month,
      start_date: start,
      end_date: end,
      status: body.status,
      notes: body.notes ?? null,
      created_at: now(),
    });
    db.cycles.push({ ...cycle, workspace_id: auth.ws });
    const before = db.statements.length;
    for (const account of inWorkspace(db.accounts, auth.ws)) {
      if (account.kind === 'credit_card' && account.archived_at === null) {
        createStatements(auth.ws, account);
      }
    }
    if (current) closeAndCarry(auth.ws, current, now());
    const carried = carryIntoNew(auth.ws, cycle);
    const goals = planNewCycle(auth.ws, cycle.id);
    if (current) saveBankBalance(auth.ws, cycle.id, bankBalance(auth.ws, current.id));
    const ref = body.reference_month;
    const response: CreatedCycle = {
      cycle,
      generated: {
        statements: db.statements.length - before,
        recurring_transactions: inWorkspace(db.recurring, auth.ws).filter(
          (r) =>
            r.archived_at === null &&
            r.starts_on_month <= ref &&
            (r.ends_on_month === null || r.ends_on_month >= ref),
        ).length,
        installment_transactions: inWorkspace(db.plans, auth.ws).filter(
          (p) =>
            p.cancelled_at === null &&
            p.first_reference_month <= ref &&
            p.last_reference_month >= ref,
        ).length,
        carryovers: carried,
        goal_contributions: goals,
      },
    };
    return created(response, `/v1/workspaces/${auth.ws}/cycles/${cycle.id}`);
  }),

  http.patch(wsUrl('/cycles/:id'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const cycle = db.cycles.find((c) => c.workspace_id === auth.ws && c.id === params.id);
    if (!cycle) return notFound();
    const parsed = await parseBody(request, updateCycleSchema);
    if ('error' in parsed) return parsed.error;
    const body = parsed.data;
    const datesChange = body.start_date !== undefined || body.end_date !== undefined;
    if (datesChange && cycle.status === 'closed') {
      const field = body.start_date !== undefined ? 'start_date' : 'end_date';
      return errorResponse(409, 'CYCLE_CLOSED', [{ field, issue: 'cycle_closed' }]);
    }
    const start = body.start_date ?? cycle.start_date;
    const end = body.end_date ?? cycle.end_date;
    if (end < start) {
      return errorResponse(400, 'VALIDATION_ERROR', [
        { field: 'end_date', issue: 'must not be before start_date' },
      ]);
    }
    const others = db.cycles.filter((c) => c.workspace_id === auth.ws && c.id !== cycle.id);
    if (others.some((c) => overlaps(start, end, c.start_date, c.end_date))) {
      return errorResponse(409, 'CYCLE_OVERLAP');
    }
    if (body.label !== undefined) cycle.label = body.label;
    if (body.notes !== undefined) cycle.notes = body.notes;
    const dues = realignDueDates(auth.ws, cycle, { start_date: start, end_date: end });
    cycle.start_date = start;
    cycle.end_date = end;
    const outside = datesChange
      ? inWorkspace(db.transactions, auth.ws).filter(
          (t) => t.cycle_id === cycle.id && (t.occurred_on < start || t.occurred_on > end),
        ).length
      : 0;
    const response: UpdatedCycle = {
      ...unscoped(cycle),
      transactions_outside_range: outside,
      due_dates_updated: dues,
    };
    return HttpResponse.json(response);
  }),

  http.get(wsUrl('/cycles/:id/summary'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    if (!db.cycles.some((c) => c.workspace_id === auth.ws && c.id === params.id)) {
      return notFound();
    }
    return HttpResponse.json(cycleSummary(auth.ws, String(params.id)));
  }),

  /** Saldo no banco (BE-194): informar, somar ou tirar, e deixar de usar. */
  http.put(wsUrl('/cycles/:id/bank-balance'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const blocked = notCurrent(auth.ws, params.id);
    if (blocked) return blocked;
    const body = (await request.json()) as PutBankBalanceBody;
    saveBankBalance(auth.ws, String(params.id), body.balance_cents);
    return HttpResponse.json(cycleSummary(auth.ws, String(params.id)));
  }),

  http.post(wsUrl('/cycles/:id/bank-balance/adjust'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const blocked = notCurrent(auth.ws, params.id);
    if (blocked) return blocked;
    const balance = bankBalance(auth.ws, String(params.id));
    if (balance === null) return businessRule('no_bank_balance');
    const body = (await request.json()) as AdjustBankBalanceBody;
    saveBankBalance(auth.ws, String(params.id), balance + body.amount_cents);
    return HttpResponse.json(cycleSummary(auth.ws, String(params.id)));
  }),

  http.delete(wsUrl('/cycles/:id/bank-balance'), ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const blocked = notCurrent(auth.ws, params.id);
    if (blocked) return blocked;
    saveBankBalance(auth.ws, String(params.id), null);
    return new HttpResponse(null, { status: 204 });
  }),

  /** Checklist (BE-059): despesas e receitas, com `pending_only` e `type`. */
  http.get(wsUrl('/cycles/:id/checklist'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    if (!db.cycles.some((c) => c.workspace_id === auth.ws && c.id === params.id)) {
      return notFound();
    }
    const query = new URL(request.url).searchParams;
    const pendingOnly = query.get('pending_only') === 'true';
    const type = query.get('type');
    const items = checklistItems(auth.ws, String(params.id))
      .filter((i) => !pendingOnly || !i.is_settled)
      .filter((i) => !type || i.type === type)
      .sort(checklistOrder);
    return HttpResponse.json({
      expenses: items.filter((i) => i.type === 'expense'),
      incomes: items.filter((i) => i.type === 'income'),
    });
  }),

  /** O que vence (BE-202), dos ciclos não fechados. Só a lista muda com `until`. */
  http.get(wsUrl('/due-items'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const today = todayIn(auth.user.timezone);
    const until = new URL(request.url).searchParams.get('until') ?? today;
    const items = inWorkspace(db.cycles, auth.ws)
      .filter((c) => c.status !== 'closed')
      .flatMap((c) =>
        checklistItems(auth.ws, c.id).flatMap((i): DueItems['items'] =>
          i.item_kind === 'goal_contribution' ||
          i.item_kind === 'goal_withdrawal' ||
          i.item_kind === 'budget' ||
          i.due_date === null ||
          i.pending_cents <= 0 ||
          (i.type === 'income' && !db.push.preferences.include_income)
            ? []
            : [
                {
                  cycle_id: c.id,
                  item_kind: i.item_kind,
                  item_id: i.item_id,
                  label: i.label,
                  type: i.type,
                  due_date: i.due_date,
                  pending_cents: i.pending_cents,
                },
              ],
        ),
      )
      .sort((a, b) => a.due_date.localeCompare(b.due_date));
    return HttpResponse.json({
      today,
      until,
      overdue_count: items.filter((i) => i.due_date < today).length,
      today_count: items.filter((i) => i.due_date === today).length,
      items: items.filter((i) => i.due_date <= until),
    } satisfies DueItems);
  }),

  /** Totais por categoria (BE-060), com `share` e `group_by`. */
  http.get(wsUrl('/cycles/:id/category-totals'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    if (!db.cycles.some((c) => c.workspace_id === auth.ws && c.id === params.id)) {
      return notFound();
    }
    const query = new URL(request.url).searchParams;
    const share = query.get('share') ?? 'total';
    const groupBy = query.get('group_by') ?? 'category';
    if (
      (share !== 'total' && share !== 'mine') ||
      (groupBy !== 'category' && groupBy !== 'parent')
    ) {
      return errorResponse(400, 'VALIDATION_ERROR', [
        { field: share !== 'total' && share !== 'mine' ? 'share' : 'group_by', issue: 'invalid' },
      ]);
    }
    return HttpResponse.json(categoryTotals(auth.ws, String(params.id), { share, groupBy }));
  }),

  /** Saldo de cada pessoa no ciclo (BE-104). */
  http.get(wsUrl('/cycles/:id/people-balances'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    if (!db.cycles.some((c) => c.workspace_id === auth.ws && c.id === params.id)) {
      return notFound();
    }
    return HttpResponse.json(cyclePeopleBalances(auth.ws, String(params.id)));
  }),

  /** Faturas do ciclo (BE-061). */
  http.get(wsUrl('/cycles/:id/statements'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    if (!db.cycles.some((c) => c.workspace_id === auth.ws && c.id === params.id)) {
      return notFound();
    }
    return HttpResponse.json({ items: cycleStatements(auth.ws, String(params.id)) });
  }),

  /** Datas da fatura só neste ciclo (BE-157); `custom_dates: false` volta às do cartão. */
  http.patch(wsUrl('/statements/:id'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const statement = db.statements.find((s) => s.workspace_id === auth.ws && s.id === params.id);
    if (!statement) return notFound();
    const cycle = db.cycles.find((c) => c.id === statement.cycle_id)!;
    if (cycle.status === 'closed') return errorResponse(409, 'CYCLE_CLOSED');
    const body = (await request.json()) as UpdateStatementBody;
    if (statement.closed_on && body.closing_date) {
      return errorResponse(422, 'BUSINESS_RULE', [{ issue: 'statement_closed' }]);
    }
    if (body.custom_dates === false) {
      const card = db.accounts.find((a) => a.id === statement.account_id)!;
      Object.assign(statement, { ...statementDates(cycle, card), custom_dates: false });
    } else {
      const closing = body.closing_date ?? statement.closing_date;
      const due = body.due_date ?? statement.due_date;
      if (closing && due && due <= closing) {
        return errorResponse(400, 'VALIDATION_ERROR', [
          { field: 'due_date', issue: 'must be after closing_date' },
        ]);
      }
      Object.assign(statement, { closing_date: closing, due_date: due, custom_dates: true });
    }
    return HttpResponse.json(
      cycleStatements(auth.ws, statement.cycle_id).find((s) => s.id === statement.id),
    );
  }),

  /** Fechar a fatura com a data e o valor reais (BE-197), a prévia e reabrir. */
  http.get(wsUrl('/statements/:id/close-preview'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const closedOn = new URL(request.url).searchParams.get('closed_on') ?? '';
    const found = closePreview(auth.ws, String(params.id), closedOn);
    return 'error' in found ? found.error : HttpResponse.json(found.preview);
  }),

  http.post(wsUrl('/statements/:id/close'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const body = (await request.json()) as CloseStatementBody;
    const found = closePreview(auth.ws, String(params.id), body.closed_on);
    if ('error' in found) return found.error;
    const { statement, preview } = found;
    if (db.cycles.find((c) => c.id === statement.cycle_id)!.status === 'closed') {
      return errorResponse(409, 'CYCLE_CLOSED');
    }
    const ids = body.move_transaction_ids ?? [];
    const target = new Map([
      ...preview.leaving
        .filter((p) => p.can_move)
        .map((p) => [p.id, preview.next_cycle!.id] as const),
      ...preview.entering.map((p) => [p.id, statement.cycle_id] as const),
    ]);
    if (ids.some((id) => !target.has(id))) {
      return errorResponse(422, 'BUSINESS_RULE', [{ issue: 'transaction_not_movable' }]);
    }
    for (const id of ids) {
      db.transactions.find((t) => t.id === id)!.cycle_id = target.get(id)!;
    }
    statement.closed_on = body.closed_on;
    statement.closed_amount_cents = body.closed_amount_cents;
    return HttpResponse.json(
      cycleStatements(auth.ws, statement.cycle_id).find((s) => s.id === statement.id),
    );
  }),

  http.delete(wsUrl('/statements/:id/close'), ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const statement = db.statements.find((s) => s.workspace_id === auth.ws && s.id === params.id);
    if (!statement) return notFound();
    if (db.cycles.find((c) => c.id === statement.cycle_id)!.status === 'closed') {
      return errorResponse(409, 'CYCLE_CLOSED');
    }
    statement.closed_on = null;
    statement.closed_amount_cents = null;
    return HttpResponse.json(
      cycleStatements(auth.ws, statement.cycle_id).find((s) => s.id === statement.id),
    );
  }),

  /** Pagar a fatura (BE-062) e desfazer (BE-063). Ciclo fechado: `409 CYCLE_CLOSED`. */
  http.post(wsUrl('/statements/:id/settle'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const statement = db.statements.find((s) => s.workspace_id === auth.ws && s.id === params.id);
    if (!statement) return notFound();
    const cycle = db.cycles.find((c) => c.id === statement.cycle_id);
    if (cycle?.status === 'closed') return errorResponse(409, 'CYCLE_CLOSED');
    const text = await request.text();
    const body = (text ? JSON.parse(text) : {}) as {
      settled_amount_cents?: number;
      settled_at?: string;
    };
    // O valor informado é o total pago (BE-116); sem ele, paga o valor atual. Já quitada: sem mudança.
    const view = () =>
      cycleStatements(auth.ws, statement.cycle_id).find((s) => s.id === statement.id)!;
    if (view().status !== 'paid') {
      statement.settled_amount_cents = body.settled_amount_cents ?? view().amount_cents;
      statement.settled_at = body.settled_at ?? now();
    }
    return HttpResponse.json(view());
  }),

  http.delete(wsUrl('/statements/:id/settle'), ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const statement = db.statements.find((s) => s.workspace_id === auth.ws && s.id === params.id);
    if (!statement) return notFound();
    const cycle = db.cycles.find((c) => c.id === statement.cycle_id);
    if (cycle?.status === 'closed') return errorResponse(409, 'CYCLE_CLOSED');
    statement.settled_at = null;
    statement.settled_amount_cents = null;
    return HttpResponse.json(
      cycleStatements(auth.ws, statement.cycle_id).find((s) => s.id === statement.id),
    );
  }),

  /** Tornar atual (BE-055): `planned` → `open`, fechando o atual com `close_current`. */
  http.post(wsUrl('/cycles/:id/open'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const cycle = db.cycles.find((c) => c.workspace_id === auth.ws && c.id === params.id);
    if (!cycle) return notFound();
    const text = await request.text();
    const closeCurrent = text
      ? (JSON.parse(text) as { close_current?: boolean }).close_current
      : false;
    if (cycle.status === 'open') return HttpResponse.json(unscoped(cycle));
    if (cycle.status === 'closed') return businessRule('use_reopen');
    const current = db.cycles.find((c) => c.workspace_id === auth.ws && c.status === 'open');
    if (current && !closeCurrent) {
      return errorResponse(409, 'OPEN_CYCLE_EXISTS', [
        { issue: 'open_cycle', cycle_id: current.id },
      ]);
    }
    if (current) {
      closeAndCarry(auth.ws, current, now());
      const balance = bankBalance(auth.ws, current.id);
      if (balance !== null) saveBankBalance(auth.ws, cycle.id, balance);
    }
    cycle.status = 'open';
    return HttpResponse.json(unscoped(cycle));
  }),

  /**
   * Fechar (BE-056), com `?dry_run=true` para conferir antes. Os pendentes são os itens não
   * quitados do checklist: receitas primeiro, depois por vencimento. O saldo das pessoas e o resto
   * da fatura paga em parte passam para o próximo ciclo não fechado e vêm em `carryovers` (BE-113, BE-117).
   */
  http.post(wsUrl('/cycles/:id/close'), ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const cycle = db.cycles.find((c) => c.workspace_id === auth.ws && c.id === params.id);
    if (!cycle) return notFound();
    const dryRun = new URL(request.url).searchParams.get('dry_run') === 'true';
    const items = checklistItems(auth.ws, cycle.id);
    const isPending = (i: ChecklistItem): i is Extract<ChecklistItem, PendingKind> =>
      !i.is_settled &&
      (i.item_kind === 'transaction' ||
        i.item_kind === 'goal_contribution' ||
        (i.item_kind === 'statement' && i.status === 'open'));
    const pending: PendingItem[] = items
      .filter(isPending)
      .sort(
        (a, b) =>
          (a.type === 'income' ? 0 : 1) - (b.type === 'income' ? 0 : 1) ||
          (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'),
      )
      .map(({ item_kind, item_id, label, type, due_date, pending_cents }) => ({
        item_kind,
        item_id,
        label,
        type,
        due_date,
        amount_cents: pending_cents,
        pending_cents,
      }));
    // Antes de gravar: a resposta lista o que passa, que na origem fica em 0 depois.
    const carryovers = pendingCarryovers(auth.ws, cycle.id, carryTarget(auth.ws, cycle));
    if (!dryRun && cycle.status !== 'closed') closeAndCarry(auth.ws, cycle, now());
    const body: ClosedCycle = {
      cycle: dryRun ? { ...unscoped(cycle), status: 'closed', closed_at: now() } : unscoped(cycle),
      pending_items: pending,
      carryovers,
    };
    return HttpResponse.json(body);
  }),

  http.post(wsUrl('/cycles/:id/reopen'), ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const cycle = db.cycles.find((c) => c.workspace_id === auth.ws && c.id === params.id);
    if (!cycle) return notFound();
    if (cycle.status !== 'closed') return businessRule('not_closed');
    const blocked = undoCarryOut(auth.ws, cycle.id);
    if (blocked) return businessRule('carryover_in_closed_cycle', { cycle_id: blocked });
    cycle.status = 'planned';
    cycle.closed_at = null;
    return HttpResponse.json(unscoped(cycle));
  }),

  /** O que não volta se o ciclo for excluído (BE-179). */
  http.get(wsUrl('/cycles/:id/deletion-preview'), ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const cycle = db.cycles.find((c) => c.workspace_id === auth.ws && c.id === params.id);
    if (!cycle) return notFound();
    if (cycle.status !== 'planned') return businessRule('not_planned');
    const here = <T extends { cycle_id: string | null }>(rows: T[]) =>
      rows.filter((r) => r.cycle_id === cycle.id);
    const all = here(db.transactions);
    const manual = all.filter((x) => !x.recurring_template_id && !x.installment_plan_id);
    const generated = all.filter((x) => !manual.includes(x));
    const statements = here(db.statements);
    const sum = (type: 'expense' | 'income') =>
      manual.filter((x) => x.type === type).reduce((total, x) => total + x.amount_cents, 0);
    const body: CycleDeletionPreview = {
      manual_transactions_count: manual.length,
      manual_expense_cents: sum('expense'),
      manual_income_cents: sum('income'),
      settled_count: [...generated, ...statements].filter((x) => x.settled_at !== null).length,
      settlements_count: here(db.settlements).length,
      goal_movements_count: here(db.goalMovements).length,
      adjustments_count:
        generated.filter((x) => x.custom_dates || x.custom_amount).length +
        statements.filter((x) => x.custom_dates).length +
        here(db.agreements).length +
        here(db.budgets).length +
        here(db.budgetClosures).length,
    };
    return HttpResponse.json(body);
  }),

  /** Excluir ciclo planejado (BE-179), com tudo o que está nele. */
  http.delete(wsUrl('/cycles/:id'), ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const cycle = db.cycles.find((c) => c.workspace_id === auth.ws && c.id === params.id);
    if (!cycle) return notFound();
    if (cycle.status !== 'planned') return businessRule('not_planned');
    const others = <T extends { cycle_id: string | null }>(rows: T[]) =>
      rows.filter((r) => r.cycle_id !== cycle.id);
    db.transactions = others(db.transactions);
    db.deletedTransactions = others(db.deletedTransactions);
    db.statements = others(db.statements);
    db.settlements = others(db.settlements);
    db.goalMovements = others(db.goalMovements);
    db.goalPlans = others(db.goalPlans);
    db.agreements = others(db.agreements);
    db.budgets = others(db.budgets);
    db.budgetClosures = others(db.budgetClosures);
    redirectCarriedInto(auth.ws, cycle.id);
    return new HttpResponse(null, { status: 204 });
  }),
];
