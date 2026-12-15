import { http, HttpResponse, type RequestHandler } from 'msw';
import type { MeResponse } from '@/features/auth/types';
import { updateMeSchema } from '@/features/auth/schemas';
import { db, defaultWorkspaceOf, workspacesOf } from '../db';
import { toSessionUser } from './auth';
import { apiUrl, errorResponse, parseBody, userFromRequest } from './shared';

/** `GET /v1/me` e `PATCH /v1/me` (BE-015, BE-016). */
export const meHandlers: RequestHandler[] = [
  http.get(apiUrl('/v1/me'), ({ request }) => {
    const user = userFromRequest(request);
    if (!user) return errorResponse(401, 'UNAUTHENTICATED');
    const body: MeResponse = {
      ...toSessionUser(user),
      workspaces: workspacesOf(user.id),
      default_workspace_id: defaultWorkspaceOf(user.id),
    };
    return HttpResponse.json(body);
  }),

  http.patch(apiUrl('/v1/me'), async ({ request }) => {
    const user = userFromRequest(request);
    if (!user) return errorResponse(401, 'UNAUTHENTICATED');
    const body = await parseBody(request, updateMeSchema);
    if ('error' in body) return body.error;
    const { current_password, new_password, ...profile } = body.data;
    if (current_password !== undefined && current_password !== user.password) {
      return errorResponse(401, 'INVALID_CREDENTIALS');
    }
    Object.assign(user, profile);
    if (new_password !== undefined) user.password = new_password;
    if (profile.display_name !== undefined) {
      // O nome da pessoa "eu" acompanha, nos workspaces em que é owner.
      const owned = workspacesOf(user.id).filter((w) => w.role === 'owner');
      for (const person of db.people) {
        if (person.is_self && owned.some((w) => w.id === person.workspace_id)) {
          person.name = profile.display_name;
        }
      }
    }
    return HttpResponse.json(toSessionUser(user));
  }),
];
