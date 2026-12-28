import { http, HttpResponse, type RequestHandler } from 'msw';
import type { MeResponse } from '@/features/auth/types';
import { deleteMeSchema, updateMeSchema } from '@/features/auth/schemas';
import { z } from '@/lib/zod';
import { db, defaultWorkspaceOf, endSession, workspacesOf } from '../db';
import { toSessionUser } from './auth';
import { apiUrl, errorResponse, noContent, parseBody, userFromRequest } from './shared';

/** O formulário de perfil não troca o espaço padrão; quem troca é "Seus espaços" (FE-140). */
const patchMeSchema = updateMeSchema.safeExtend({ default_workspace_id: z.uuid().optional() });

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

  // BE-150: no servidor a conta some em 30 dias; aqui, na hora.
  http.delete(apiUrl('/v1/me'), async ({ request }) => {
    const user = userFromRequest(request);
    if (!user) return errorResponse(401, 'UNAUTHENTICATED');
    const body = await parseBody(request, deleteMeSchema);
    if ('error' in body) return body.error;
    if (body.data.password !== user.password) return errorResponse(401, 'INVALID_CREDENTIALS');
    db.users = db.users.filter((u) => u.id !== user.id);
    db.members = db.members.filter((m) => m.user_id !== user.id);
    endSession(user.id);
    return noContent();
  }),

  // O link iria por e-mail: nos mocks, o token fica em `db.emailVerifications`.
  http.post(apiUrl('/v1/me/email/resend'), ({ request }) => {
    const user = userFromRequest(request);
    if (!user) return errorResponse(401, 'UNAUTHENTICATED');
    if (!user.email_verified_at) db.emailVerifications = { [`confirma-${user.id}`]: user.id };
    return noContent();
  }),

  http.patch(apiUrl('/v1/me'), async ({ request }) => {
    const user = userFromRequest(request);
    if (!user) return errorResponse(401, 'UNAUTHENTICATED');
    const body = await parseBody(request, patchMeSchema);
    if ('error' in body) return body.error;
    const { current_password, new_password, default_workspace_id, ...profile } = body.data;
    if (default_workspace_id !== undefined) {
      if (!workspacesOf(user.id).some((w) => w.id === default_workspace_id)) {
        return errorResponse(422, 'INVALID_REFERENCE', [
          { field: 'default_workspace_id', issue: 'not_found' },
        ]);
      }
      user.default_workspace_id = default_workspace_id;
    }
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
