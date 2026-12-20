import { http, HttpResponse, type RequestHandler } from 'msw';
import { createAccountSchema, updateAccountSchema } from '@/features/accounts/schemas';
import type { Account } from '@/features/accounts/types';
import { createCategorySchema, updateCategorySchema } from '@/features/categories/schemas';
import type { Category } from '@/features/categories/types';
import { createPersonSchema, updatePersonSchema } from '@/features/people/schemas';
import {
  createSplitRuleSchema,
  updateSplitRuleSchema,
  type ParticipantIn,
} from '@/features/split-rules/schemas';
import type { SplitRule } from '@/features/split-rules/types';
import { percentSum, ratiosOf, splitAmount, weightsFromRule } from '@/lib/split';
import { addMonths, clampDay, parseIsoDate, toIsoDate } from '@/lib/dates';
import { db, inWorkspace, unscoped, type Scoped } from '../db';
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
export function createStatements(ws: string, account: Account) {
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

/** `409 DUPLICATE_CODE` no campo `code`, como o backend traduz o índice único. */
const duplicateCode = () =>
  errorResponse(409, 'DUPLICATE_CODE', [{ field: 'code', issue: 'taken' }]);

/** Outra categoria ativa do workspace com o mesmo código. */
const codeTaken = (ws: string, code: string | null | undefined, except?: string) =>
  !!code &&
  db.categories.some(
    (c) => c.workspace_id === ws && c.id !== except && c.archived_at === null && c.code === code,
  );

/** Resposta da categoria: subcategoria sem cor devolve a do pai (BE-036). */
function categoryOut(ws: string, row: Category): Category {
  const out = unscoped<Category>(row as Category & { workspace_id: string });
  if (out.color === null && out.parent_id) {
    out.color =
      db.categories.find((c) => c.workspace_id === ws && c.id === out.parent_id)?.color ?? null;
  }
  return out;
}

/** Confere o pai: existe, ativo e principal (BE-036). Devolve a resposta de erro, ou `null`. */
function parentError(ws: string, parentId: string) {
  const parent = db.categories.find((c) => c.workspace_id === ws && c.id === parentId);
  if (!parent) {
    return errorResponse(422, 'INVALID_REFERENCE', [{ field: 'parent_id', issue: 'not_found' }]);
  }
  if (parent.archived_at) return businessRule('archived_reference', { field: 'parent_id' });
  if (parent.parent_id) return businessRule('max_depth', { field: 'parent_id' });
  return null;
}

/** Categorias (BE-036 a BE-038): criar, editar/restaurar e arquivar (o pai leva as filhas). */
const categoryHandlers: RequestHandler[] = [
  http.post(wsUrl('/categories'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const body = await parseBody(request, createCategorySchema);
    if ('error' in body) return body.error;
    const { id, ...fields } = body.data;
    if (id && db.categories.some((c) => c.id === id)) {
      return errorResponse(409, 'DUPLICATE_ID', [{ field: 'id', issue: 'taken' }]);
    }
    if (fields.parent_id) {
      const error = parentError(auth.ws, fields.parent_id);
      if (error) return error;
    }
    if (codeTaken(auth.ws, fields.code)) return duplicateCode();
    const row = {
      id: id ?? crypto.randomUUID(),
      parent_id: fields.parent_id ?? null,
      code: fields.code ?? null,
      name: fields.name,
      scope: fields.scope ?? 'expense',
      color: fields.color ?? null,
      sort_order: fields.sort_order ?? 0,
      archived_at: null,
      workspace_id: auth.ws,
    };
    db.categories.push(row);
    return created(categoryOut(auth.ws, row), `/v1/workspaces/${auth.ws}/categories/${row.id}`);
  }),

  http.patch(wsUrl('/categories/:id'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const row = db.categories.find((c) => c.workspace_id === auth.ws && c.id === params.id);
    if (!row) return notFound();
    const body = await parseBody(request, updateCategorySchema);
    if ('error' in body) return body.error;
    const { archived, ...fields } = body.data;

    const parentChanged = fields.parent_id !== undefined && fields.parent_id !== row.parent_id;
    if (parentChanged && fields.parent_id) {
      if (fields.parent_id === row.id) return businessRule('max_depth', { field: 'parent_id' });
      const error = parentError(auth.ws, fields.parent_id);
      if (error) return error;
      if (db.categories.some((c) => c.workspace_id === auth.ws && c.parent_id === row.id)) {
        return businessRule('max_depth', { field: 'parent_id' });
      }
    }
    if (archived === false && row.archived_at && !parentChanged && row.parent_id) {
      const parent = db.categories.find((c) => c.id === row.parent_id);
      if (parent?.archived_at) return businessRule('archived_reference', { field: 'parent_id' });
    }
    if (fields.scope && fields.scope !== row.scope && fields.scope !== 'both') {
      const incompatible = fields.scope === 'income' ? 'expense' : 'income';
      if (
        db.transactions.some(
          (tx) =>
            tx.workspace_id === auth.ws && tx.category_id === row.id && tx.type === incompatible,
        )
      ) {
        return businessRule('scope_in_use', { field: 'scope' });
      }
    }
    const willBeActive = archived === false || row.archived_at === null;
    if (willBeActive && (fields.code !== undefined || archived === false)) {
      const code = fields.code !== undefined ? fields.code : row.code;
      if (codeTaken(auth.ws, code, row.id)) return duplicateCode();
    }
    Object.assign(row, fields, archived === false ? { archived_at: null } : {});
    return HttpResponse.json(categoryOut(auth.ws, row));
  }),

  http.delete(wsUrl('/categories/:id'), ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const row = db.categories.find((c) => c.workspace_id === auth.ws && c.id === params.id);
    if (!row) return notFound();
    const when = now();
    for (const c of db.categories) {
      if (
        c.workspace_id === auth.ws &&
        (c.id === row.id || c.parent_id === row.id) &&
        !c.archived_at
      ) {
        c.archived_at = when;
      }
    }
    return noContent();
  }),
];

/** Outra pessoa ativa do workspace com o mesmo nome (sem diferenciar maiúsculas). */
const personNameTaken = (ws: string, name: string, except?: string) =>
  db.people.some(
    (p) =>
      p.workspace_id === ws && p.id !== except && p.archived_at === null && sameName(p.name, name),
  );

/** Pessoa sem o `workspace_id` e sem o saldo (que só vem na lista, BE-023). */
const personOut = (row: (typeof db.people)[number]) => ({
  id: row.id,
  name: row.name,
  is_self: row.is_self,
  notes: row.notes,
  archived_at: row.archived_at,
});

/** Regras de divisão ativas em que a pessoa participa (BE-026). */
const activeRulesOf = (ws: string, personId: string) =>
  db.splitRules
    .filter(
      (r) =>
        r.workspace_id === ws &&
        r.archived_at === null &&
        r.participants.some((p) => p.person_id === personId),
    )
    .map((r) => r.id);

/** Pessoas (BE-024 a BE-026): criar, editar/restaurar e arquivar (com `dry_run`). */
const peopleHandlers: RequestHandler[] = [
  http.post(wsUrl('/people'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const body = await parseBody(request, createPersonSchema);
    if ('error' in body) return body.error;
    const { id, ...fields } = body.data;
    if (id && db.people.some((p) => p.id === id)) {
      return errorResponse(409, 'DUPLICATE_ID', [{ field: 'id', issue: 'taken' }]);
    }
    if (personNameTaken(auth.ws, fields.name)) return duplicateName();
    const row = {
      id: id ?? crypto.randomUUID(),
      name: fields.name,
      is_self: false,
      notes: fields.notes ?? null,
      archived_at: null,
      balance_cents: 0,
      workspace_id: auth.ws,
    };
    db.people.push(row);
    return created(personOut(row), `/v1/workspaces/${auth.ws}/people/${row.id}`);
  }),

  http.patch(wsUrl('/people/:id'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const row = db.people.find((p) => p.workspace_id === auth.ws && p.id === params.id);
    if (!row) return notFound();
    const body = await parseBody(request, updatePersonSchema);
    if ('error' in body) return body.error;
    const { archived, ...fields } = body.data;
    const willBeActive = archived === false || row.archived_at === null;
    if (willBeActive && (fields.name !== undefined || archived === false)) {
      if (personNameTaken(auth.ws, fields.name ?? row.name, row.id)) return duplicateName();
    }
    Object.assign(row, fields, archived === false ? { archived_at: null } : {});
    return HttpResponse.json(personOut(row));
  }),

  http.delete(wsUrl('/people/:id'), ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const row = db.people.find((p) => p.workspace_id === auth.ws && p.id === params.id);
    if (!row) return notFound();
    if (row.is_self) return businessRule('self_person');
    const rules = activeRulesOf(auth.ws, row.id);
    if (new URL(request.url).searchParams.get('dry_run') === 'true') {
      return HttpResponse.json({ open_balance_cents: row.balance_cents ?? 0, split_rules: rules });
    }
    if (rules.length > 0) return businessRule('used_in_split_rule', { split_rule_ids: rules });
    row.archived_at ??= now();
    return noContent();
  }),
];

type RuleRow = Scoped<SplitRule>;

/** Participantes com nome, "eu" e `ratio` (BE-040): "eu" primeiro, depois por nome. */
function ruleParticipants(ws: string, method: SplitRule['method'], list: ParticipantIn[]) {
  const rows = list.map((p) => {
    const person = db.people.find((x) => x.workspace_id === ws && x.id === p.person_id)!;
    return {
      person_id: p.person_id,
      person_name: person.name,
      is_self: person.is_self,
      percent: method === 'percent' ? (p.percent ?? 0) : null,
      income_cents: method === 'income_proportional' ? (p.income_cents ?? 0) : null,
    };
  });
  rows.sort(
    (a, b) =>
      Number(b.is_self) - Number(a.is_self) ||
      a.person_name.toLowerCase().localeCompare(b.person_name.toLowerCase(), 'pt-BR'),
  );
  const ratios = ratiosOf(method, rows);
  return rows.map((r, i) => ({ ...r, ratio: ratios[i] ?? 0 }));
}

/**
 * Validações de BE-041: pessoa inexistente → `422 INVALID_REFERENCE`; os demais problemas, todos
 * juntos num `422 BUSINESS_RULE`.
 */
function ruleProblems(ws: string, method: SplitRule['method'], list: ParticipantIn[]) {
  const field = (i: number, name: string) => `participants.${i}.${name}`;
  const people = list.map((p) =>
    db.people.find((x) => x.workspace_id === ws && x.id === p.person_id),
  );
  const missing = people.flatMap((p, i) =>
    p ? [] : [{ field: field(i, 'person_id'), issue: 'not_found' }],
  );
  if (missing.length) return errorResponse(422, 'INVALID_REFERENCE', missing);
  const problems: { field: string; issue: string; [k: string]: unknown }[] = [];
  people.forEach((p, i) => {
    if (p?.archived_at) problems.push({ field: field(i, 'person_id'), issue: 'person_archived' });
    if (method === 'percent' && list[i]?.percent === undefined) {
      problems.push({ field: field(i, 'percent'), issue: 'percent_missing' });
    }
    if (method === 'income_proportional' && list[i]?.income_cents === undefined) {
      problems.push({ field: field(i, 'income_cents'), issue: 'income_missing' });
    }
  });
  const sum = percentSum(list.map((p) => ({ ...p, is_self: false })));
  if (method === 'percent' && Math.abs(sum - 100) > 0.0001) {
    problems.push({ field: 'participants', issue: 'percent_sum', sum });
  }
  if (
    method === 'income_proportional' &&
    list.reduce((s, p) => s + (p.income_cents ?? 0), 0) === 0
  ) {
    problems.push({ field: 'participants', issue: 'income_zero' });
  }
  if (method !== 'percent' && list.length < 2) {
    problems.push({ field: 'participants', issue: 'min_participants', min: 2 });
  }
  if (method !== 'percent' && !people.some((p) => p?.is_self)) {
    problems.push({ field: 'participants', issue: 'self_required' });
  }
  return problems.length ? errorResponse(422, 'BUSINESS_RULE', problems) : null;
}

/** Parcelamentos e recorrentes ativos que usam a regra (BE-042/BE-044). */
function ruleUsage(ws: string, id: string) {
  const plans = db.plans.filter(
    (p) =>
      p.workspace_id === ws &&
      p.split_rule_id === id &&
      p.cancelled_at === null &&
      (p.status.state === 'active' || p.status.state === 'not_started'),
  );
  const recurring = db.recurring.filter(
    (r) =>
      r.workspace_id === ws && r.split_rule_id === id && r.archived_at === null && r.is_active_now,
  );
  return { plans: plans.map((p) => p.id), recurring: recurring.map((r) => r.id) };
}

/** Recalcula as partes dos lançamentos da regra em ciclos `open` e `planned` (BE-043). */
function reapplyRule(ws: string, rule: RuleRow): number {
  let count = 0;
  for (const tx of db.transactions) {
    if (tx.workspace_id !== ws || tx.split_rule_id !== rule.id) continue;
    const cycle = db.cycles.find((c) => c.id === tx.cycle_id);
    if (!cycle || cycle.status === 'closed') continue;
    const { shares, my_amount_cents } = splitAmount(
      tx.amount_cents,
      weightsFromRule(rule.method, rule.participants),
    );
    tx.shares = shares
      .filter((s) => !s.is_self && s.amount_cents !== 0)
      .map((s) => ({
        person_id: s.person_id,
        person_name: rule.participants.find((p) => p.person_id === s.person_id)?.person_name ?? '',
        amount_cents: s.amount_cents,
      }));
    tx.my_amount_cents = my_amount_cents;
    count += 1;
  }
  return count;
}

const findRule = (ws: string, id: unknown) =>
  db.splitRules.find((r) => r.workspace_id === ws && r.id === id);

/** Regras de divisão (BE-040 a BE-045): lista, criar, detalhe, editar, arquivar e pré-visualizar. */
const splitRuleHandlers: RequestHandler[] = [
  http.get(wsUrl('/split-rules'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const url = new URL(request.url);
    const items = inWorkspace(db.splitRules, auth.ws)
      .filter((r) => includeArchived(url) || r.archived_at === null)
      .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase(), 'pt-BR'));
    return HttpResponse.json({ items });
  }),

  http.post(wsUrl('/split-rules'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const body = await parseBody(request, createSplitRuleSchema);
    if ('error' in body) return body.error;
    const { id, name, method, participants } = body.data;
    if (id && db.splitRules.some((r) => r.id === id)) {
      return errorResponse(409, 'DUPLICATE_ID', [{ field: 'id', issue: 'taken' }]);
    }
    const problem = ruleProblems(auth.ws, method, participants);
    if (problem) return problem;
    const row: RuleRow = {
      id: id ?? crypto.randomUUID(),
      name,
      method,
      archived_at: null,
      participants: ruleParticipants(auth.ws, method, participants),
      workspace_id: auth.ws,
    };
    db.splitRules.push(row);
    return created(unscoped(row), `/v1/workspaces/${auth.ws}/split-rules/${row.id}`);
  }),

  http.get(wsUrl('/split-rules/:id'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const row = findRule(auth.ws, params.id);
    if (!row) return notFound();
    const usage = ruleUsage(auth.ws, row.id);
    return HttpResponse.json({
      ...unscoped(row),
      usage: { installment_plans: usage.plans.length, recurring_templates: usage.recurring.length },
    });
  }),

  http.patch(wsUrl('/split-rules/:id'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const row = findRule(auth.ws, params.id);
    if (!row) return notFound();
    const body = await parseBody(request, updateSplitRuleSchema);
    if ('error' in body) return body.error;
    const { name, method, participants, reapply_to_open_cycles, archived } = body.data;
    if (method && method !== row.method && !participants) {
      return errorResponse(400, 'VALIDATION_ERROR', [
        { field: 'participants', issue: 'required when method changes' },
      ]);
    }
    const nextMethod = method ?? row.method;
    if (participants) {
      const problem = ruleProblems(auth.ws, nextMethod, participants);
      if (problem) return problem;
    }
    if (name !== undefined) row.name = name;
    row.method = nextMethod;
    if (participants) row.participants = ruleParticipants(auth.ws, nextMethod, participants);
    if (archived === false) row.archived_at = null;
    const out: Record<string, unknown> = { ...unscoped(row) };
    if (reapply_to_open_cycles) out.reapplied_transactions = reapplyRule(auth.ws, row);
    return HttpResponse.json(out);
  }),

  http.delete(wsUrl('/split-rules/:id'), ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const row = findRule(auth.ws, params.id);
    if (!row) return notFound();
    if (row.archived_at) return noContent();
    const usage = ruleUsage(auth.ws, row.id);
    if (usage.plans.length || usage.recurring.length) {
      return businessRule('rule_in_use', {
        installment_plan_ids: usage.plans,
        recurring_template_ids: usage.recurring,
      });
    }
    row.archived_at = now();
    return noContent();
  }),

  http.get(wsUrl('/split-rules/:id/preview'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const row = findRule(auth.ws, params.id);
    if (!row) return notFound();
    const raw = new URL(request.url).searchParams.get('amount_cents');
    const amount = raw === null ? NaN : Number(raw);
    if (!Number.isSafeInteger(amount)) {
      return errorResponse(400, 'VALIDATION_ERROR', [{ field: 'amount_cents', issue: 'required' }]);
    }
    const { shares, my_amount_cents } = splitAmount(
      amount,
      weightsFromRule(row.method, row.participants),
    );
    return HttpResponse.json({
      amount_cents: amount,
      shares: shares.map((s, i) => ({ ...s, person_name: row.participants[i]?.person_name ?? '' })),
      my_amount_cents,
    });
  }),
];

/**
 * Listas de cadastro que os componentes base usam (FE-006): contas (BE-030), categorias (BE-035) e
 * pessoas (BE-023), com os filtros de query. As telas de cadastro (M3) acrescentam o resto.
 */
export const registerHandlers: RequestHandler[] = [
  ...accountHandlers,
  ...categoryHandlers,
  ...peopleHandlers,
  ...splitRuleHandlers,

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
    // "Eu" primeiro, depois por nome, sem diferenciar maiúsculas; com o saldo total de cada uma.
    const items = inWorkspace(db.people, auth.ws)
      .filter((p) => includeArchived(url) || p.archived_at === null)
      .sort(
        (a, b) =>
          Number(b.is_self) - Number(a.is_self) ||
          a.name.toLowerCase().localeCompare(b.name.toLowerCase(), 'pt-BR'),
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
