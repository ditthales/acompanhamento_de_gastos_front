import { http, HttpResponse, type RequestHandler } from 'msw';
import {
  createPrepaidCardSchema,
  createPrepaidMovementSchema,
  putPrepaidBalanceSchema,
  updatePrepaidCardSchema,
  updatePrepaidMovementSchema,
} from '@/features/prepaid/schemas';
import type {
  PrepaidCard,
  PrepaidCardList,
  PrepaidMovementList,
  PrepaidMovementResult,
} from '@/features/prepaid/types';
import { addDays, addMonths, daysBetween, onDay, todayIn } from '@/lib/dates';
import { db, unscoped, type DbPrepaidCard, type DbPrepaidMovement } from '../db';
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

/** A recarga pode cair até uma semana antes do dia previsto. */
const EARLY_DAYS = 7;
const NO_FORECAST = { next_topup_on: null, overdue_topup_on: null, per_day_cents: null };

/** Recarga prevista e valor por dia: a mesma conta da API (BE-204, D-048). */
function topupForecast(card: {
  balance_cents: number;
  topup_day: number | null;
  last_topup_on: string | null;
  last_checked_on: string | null;
  today: string;
}): Pick<PrepaidCard, keyof typeof NO_FORECAST> {
  const { topup_day: day, today } = card;
  if (day === null) return NO_FORECAST;
  const expected = (n: number) => onDay(addMonths(onDay(today, 1), n), day);
  const toppedUp = (on: string) =>
    card.last_topup_on !== null && card.last_topup_on >= addDays(on, -EARLY_DAYS);
  const latest = expected(0) <= today ? expected(0) : expected(-1);
  const checked = card.last_checked_on !== null && card.last_checked_on >= latest;
  const overdue = toppedUp(latest) || checked ? null : latest;
  let n = expected(0) > today ? 0 : 1;
  while (toppedUp(expected(n))) n += 1;
  const next = expected(n);
  return {
    next_topup_on: next,
    overdue_topup_on: overdue,
    per_day_cents:
      overdue || card.balance_cents <= 0
        ? null
        : Math.floor(card.balance_cents / daysBetween(today, next)),
  };
}

const lastOn = (rows: { occurred_on: string }[]) =>
  rows
    .map((m) => m.occurred_on)
    .sort()
    .at(-1) ?? null;

/** Linha do banco → `PrepaidCard` da API, com o saldo e a previsão de hoje. */
export function prepaidView(card: DbPrepaidCard, today: string): PrepaidCard {
  const movements = db.prepaidMovements.filter((m) => m.card_id === card.id);
  const balance_cents = movements.reduce((sum, m) => sum + m.amount_cents, 0);
  const last_checked_on = lastOn(
    movements.filter((m) => m.kind === 'opening' || m.kind === 'adjustment'),
  );
  const last_topup_on = lastOn(movements.filter((m) => m.kind === 'topup'));
  const { topup_day } = card;
  return {
    ...unscoped<Omit<DbPrepaidCard, 'workspace_id'>>(card),
    balance_cents,
    last_checked_on,
    ...(card.archived_at
      ? NO_FORECAST
      : topupForecast({ balance_cents, topup_day, last_topup_on, last_checked_on, today })),
  };
}

const cardsOf = (ws: string) => db.prepaidCards.filter((c) => c.workspace_id === ws);

const nameTaken = (ws: string, name: string, except?: string) =>
  cardsOf(ws).some(
    (c) => c.id !== except && !c.archived_at && c.name.toLowerCase() === name.toLowerCase(),
  );

const duplicateName = () =>
  errorResponse(409, 'DUPLICATE_NAME', [{ field: 'name', issue: 'duplicate' }]);

const futureDate = () => businessRule('future_date', { field: 'occurred_on' });

/** Um cartão que aceita lançamento, ou a resposta de erro. */
function activeCard(ws: string, id: unknown): DbPrepaidCard | Response {
  const card = cardsOf(ws).find((c) => c.id === id);
  if (!card) return notFound();
  return card.archived_at ? businessRule('archived_reference') : card;
}

/** Um movimento que se pode mudar, com o cartão dele, ou a resposta de erro. */
function openMovement(ws: string, id: unknown) {
  const row = db.prepaidMovements.find((m) => m.workspace_id === ws && m.id === id);
  if (!row) return notFound();
  const card = activeCard(ws, row.card_id);
  if (card instanceof Response) return card;
  return row.kind === 'opening' ? businessRule('opening_movement') : { row, card };
}

const resultOf = (
  row: DbPrepaidMovement,
  card: DbPrepaidCard,
  today: string,
): PrepaidMovementResult => ({ movement: unscoped(row), card: prepaidView(card, today) });

/** Cartões pré-pagos (BE-204). */
export const prepaidHandlers: RequestHandler[] = [
  http.get(wsUrl('/prepaid-cards'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const archived = new URL(request.url).searchParams.get('include_archived') === 'true';
    const today = todayIn(auth.user.timezone);
    const body: PrepaidCardList = {
      items: cardsOf(auth.ws)
        .filter((c) => archived || !c.archived_at)
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
        .map((c) => prepaidView(c, today)),
    };
    return HttpResponse.json(body);
  }),

  http.post(wsUrl('/prepaid-cards'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const parsed = await parseBody(request, createPrepaidCardSchema);
    if ('error' in parsed) return parsed.error;
    const { balance_cents = 0, ...body } = parsed.data;
    if (db.prepaidCards.some((c) => c.id === body.id)) return errorResponse(409, 'DUPLICATE_ID');
    if (nameTaken(auth.ws, body.name)) return duplicateName();
    const row: DbPrepaidCard = {
      workspace_id: auth.ws,
      id: body.id ?? crypto.randomUUID(),
      name: body.name,
      color: body.color ?? null,
      topup_cents: body.topup_cents ?? null,
      topup_day: body.topup_day ?? null,
      archived_at: null,
    };
    const today = todayIn(auth.user.timezone);
    db.prepaidCards.push(row);
    db.prepaidMovements.push({
      workspace_id: auth.ws,
      id: crypto.randomUUID(),
      card_id: row.id,
      kind: 'opening',
      amount_cents: balance_cents,
      occurred_on: today,
      description: null,
      created_at: now(),
    });
    return created(prepaidView(row, today), `/v1/workspaces/${auth.ws}/prepaid-cards/${row.id}`);
  }),

  http.get(wsUrl('/prepaid-cards/:id'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const row = cardsOf(auth.ws).find((c) => c.id === params.id);
    return row ? HttpResponse.json(prepaidView(row, todayIn(auth.user.timezone))) : notFound();
  }),

  http.patch(wsUrl('/prepaid-cards/:id'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const parsed = await parseBody(request, updatePrepaidCardSchema);
    if ('error' in parsed) return parsed.error;
    const row = cardsOf(auth.ws).find((c) => c.id === params.id);
    if (!row) return notFound();
    const { archived, ...changes } = parsed.data;
    const next: DbPrepaidCard = {
      ...row,
      ...changes,
      archived_at: archived === false ? null : row.archived_at,
    };
    if ((next.topup_cents === null) !== (next.topup_day === null)) {
      return businessRule('incomplete_topup', {
        field: next.topup_cents === null ? 'topup_cents' : 'topup_day',
      });
    }
    if (!next.archived_at && nameTaken(auth.ws, next.name, row.id)) return duplicateName();
    Object.assign(row, next);
    return HttpResponse.json(prepaidView(row, todayIn(auth.user.timezone)));
  }),

  http.delete(wsUrl('/prepaid-cards/:id'), ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const row = cardsOf(auth.ws).find((c) => c.id === params.id);
    if (!row) return notFound();
    row.archived_at ??= now();
    return noContent();
  }),

  http.get(wsUrl('/prepaid-cards/:id/movements'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    if (!cardsOf(auth.ws).some((c) => c.id === params.id)) return notFound();
    const q = new URL(request.url).searchParams;
    const limit = Number(q.get('limit') ?? 100);
    const offset = Number(atob(q.get('cursor') ?? btoa('0')));
    const all = db.prepaidMovements
      .filter((m) => m.card_id === params.id)
      // No mesmo instante, o que entrou por último vem antes.
      .reverse()
      .sort(
        (a, b) =>
          b.occurred_on.localeCompare(a.occurred_on) || b.created_at.localeCompare(a.created_at),
      );
    const body: PrepaidMovementList = {
      items: all.slice(offset, offset + limit).map(unscoped),
      next_cursor: offset + limit < all.length ? btoa(String(offset + limit)) : null,
    };
    return HttpResponse.json(body);
  }),

  http.post(wsUrl('/prepaid-cards/:id/movements'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const parsed = await parseBody(request, createPrepaidMovementSchema);
    if ('error' in parsed) return parsed.error;
    const card = activeCard(auth.ws, params.id);
    if (card instanceof Response) return card;
    const { data: body } = parsed;
    const today = todayIn(auth.user.timezone);
    const occurred_on = body.occurred_on ?? today;
    if (occurred_on > today) return futureDate();
    if (db.prepaidMovements.some((m) => m.id === body.id)) {
      return errorResponse(409, 'DUPLICATE_ID');
    }
    const row: DbPrepaidMovement = {
      workspace_id: auth.ws,
      id: body.id ?? crypto.randomUUID(),
      card_id: card.id,
      kind: body.kind,
      amount_cents: body.kind === 'spend' ? -body.amount_cents : body.amount_cents,
      occurred_on,
      description: body.description ?? null,
      created_at: now(),
    };
    db.prepaidMovements.push(row);
    return created(
      resultOf(row, card, today),
      `/v1/workspaces/${auth.ws}/prepaid-movements/${row.id}`,
    );
  }),

  http.put(wsUrl('/prepaid-cards/:id/balance'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const parsed = await parseBody(request, putPrepaidBalanceSchema);
    if ('error' in parsed) return parsed.error;
    const card = activeCard(auth.ws, params.id);
    if (card instanceof Response) return card;
    const today = todayIn(auth.user.timezone);
    const row: DbPrepaidMovement = {
      workspace_id: auth.ws,
      id: crypto.randomUUID(),
      card_id: card.id,
      kind: 'adjustment',
      amount_cents: parsed.data.balance_cents - prepaidView(card, today).balance_cents,
      occurred_on: today,
      description: null,
      created_at: now(),
    };
    db.prepaidMovements.push(row);
    return HttpResponse.json(resultOf(row, card, today));
  }),

  http.patch(wsUrl('/prepaid-movements/:id'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const parsed = await parseBody(request, updatePrepaidMovementSchema);
    if ('error' in parsed) return parsed.error;
    const found = openMovement(auth.ws, params.id);
    if (found instanceof Response) return found;
    const { row, card } = found;
    if (row.kind === 'adjustment') return businessRule('adjustment_movement');
    const { amount_cents, occurred_on, description } = parsed.data;
    const today = todayIn(auth.user.timezone);
    if (occurred_on && occurred_on > today) return futureDate();
    if (amount_cents) row.amount_cents = row.kind === 'spend' ? -amount_cents : amount_cents;
    if (occurred_on) row.occurred_on = occurred_on;
    if (description !== undefined) row.description = description;
    return HttpResponse.json(resultOf(row, card, today));
  }),

  http.delete(wsUrl('/prepaid-movements/:id'), ({ request, params }) => {
    const auth = access(request, params.ws, 'editor');
    if ('error' in auth) return auth.error;
    const found = openMovement(auth.ws, params.id);
    if (found instanceof Response) return found;
    db.prepaidMovements = db.prepaidMovements.filter((m) => m !== found.row);
    return HttpResponse.json(prepaidView(found.card, todayIn(auth.user.timezone)));
  }),
];
