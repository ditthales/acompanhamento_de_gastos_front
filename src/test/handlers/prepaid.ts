import { http, HttpResponse, type RequestHandler } from 'msw';
import { createPrepaidCardSchema, updatePrepaidCardSchema } from '@/features/prepaid/schemas';
import type { PrepaidCard, PrepaidCardList } from '@/features/prepaid/types';
import { addDays, addMonths, daysBetween, onDay, todayIn } from '@/lib/dates';
import { db, unscoped, type DbPrepaidCard } from '../db';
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
];
