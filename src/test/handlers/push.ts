import { http, HttpResponse, type RequestHandler } from 'msw';
import type { NotificationPreferences, PushStatus } from '@/features/notifications/types';
import { db } from '../db';
import { apiUrl, errorResponse, noContent, notFound, userFromRequest } from './shared';

/** Um ponto P-256 qualquer: a chave de verdade fica no servidor. */
export const MOCK_PUSH_KEY =
  'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4';

const endpointOf = async (request: Request) =>
  ((await request.json()) as { endpoint: string }).endpoint;

/** Notificações neste aparelho e as preferências (BE-200). */
export const pushHandlers: RequestHandler[] = [
  http.get(apiUrl('/v1/me/push'), ({ request }) => {
    if (!userFromRequest(request)) return errorResponse(401, 'UNAUTHENTICATED');
    const { enabled } = db.push;
    return HttpResponse.json({
      enabled,
      public_key: enabled ? MOCK_PUSH_KEY : null,
    } satisfies PushStatus);
  }),

  http.put(apiUrl('/v1/me/push/subscription'), async ({ request }) => {
    const user = userFromRequest(request);
    if (!user) return errorResponse(401, 'UNAUTHENTICATED');
    if (!db.push.enabled) return errorResponse(409, 'PUSH_DISABLED');
    const endpoint = await endpointOf(request);
    const others = (db.push.devices[endpoint] ?? []).filter((id) => id !== user.id);
    db.push.devices[endpoint] = [...others, user.id];
    return noContent();
  }),

  http.delete(apiUrl('/v1/me/push/subscription'), async ({ request }) => {
    const user = userFromRequest(request);
    if (!user) return errorResponse(401, 'UNAUTHENTICATED');
    const endpoint = await endpointOf(request);
    const others = (db.push.devices[endpoint] ?? []).filter((id) => id !== user.id);
    if (others.length > 0) db.push.devices[endpoint] = others;
    else delete db.push.devices[endpoint];
    return noContent();
  }),

  http.post(apiUrl('/v1/me/push/test'), async ({ request }) => {
    const user = userFromRequest(request);
    if (!user) return errorResponse(401, 'UNAUTHENTICATED');
    const endpoint = await endpointOf(request);
    if (!db.push.devices[endpoint]?.includes(user.id)) return notFound();
    db.push.tests.push(endpoint);
    return noContent();
  }),

  http.get(apiUrl('/v1/me/notification-preferences'), ({ request }) =>
    userFromRequest(request)
      ? HttpResponse.json(db.push.preferences)
      : errorResponse(401, 'UNAUTHENTICATED'),
  ),

  http.patch(apiUrl('/v1/me/notification-preferences'), async ({ request }) => {
    if (!userFromRequest(request)) return errorResponse(401, 'UNAUTHENTICATED');
    Object.assign(db.push.preferences, (await request.json()) as Partial<NotificationPreferences>);
    return HttpResponse.json(db.push.preferences);
  }),
];
