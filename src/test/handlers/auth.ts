import { http, HttpResponse, type RequestHandler } from 'msw';
import type { AuthResponse, SessionUser } from '@/features/auth/types';
import {
  forgotPasswordSchema,
  loginSchema,
  logoutSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from '@/features/auth/schemas';
import { db, defaultWorkspaceOf, type DbUser } from '../db';
import { makePerson, nextId } from '../factories';
import { apiUrl, created, errorResponse, noContent, now, parseBody, tokenFor } from './shared';

export function toSessionUser(user: DbUser): SessionUser {
  const copy: Partial<DbUser> = { ...user };
  delete copy.password;
  delete copy.default_workspace_id;
  return copy as SessionUser;
}

export function authBody(user: DbUser): AuthResponse {
  return {
    access_token: tokenFor(user.id),
    token_type: 'Bearer',
    expires_in: 900,
    user: toSessionUser(user),
    default_workspace_id: defaultWorkspaceOf(user.id),
  };
}

/** BE-010: depois de 5 falhas seguidas, o e-mail fica bloqueado por 15 minutos. */
const LOGIN_MAX_FAILURES = 5;
const LOGIN_LOCK_SECONDS = 15 * 60;

/** `refresh` e `logout` exigem `X-Requested-With: fetch` (BE-013, BE-014). */
const missingCsrfHeader = (request: Request) =>
  request.headers.get('X-Requested-With') !== 'fetch'
    ? errorResponse(400, 'VALIDATION_ERROR', [{ issue: 'missing X-Requested-With' }])
    : null;

/** Rotas de `/v1/auth` (BE-011 a BE-014). O cookie de refresh é `db.auth`. */
export const authHandlers: RequestHandler[] = [
  http.get(apiUrl('/v1/auth/registration'), () =>
    HttpResponse.json({ mode: db.registration.mode }),
  ),

  http.post(apiUrl('/v1/auth/register'), async ({ request }) => {
    const body = await parseBody(request, registerSchema);
    if ('error' in body) return body.error;
    const email = body.data.email.toLowerCase();
    const { mode, invites } = db.registration;
    const code = body.data.invite_code ?? '';
    const invitedEmail = invites[code];
    // O convite para um espaço também autoriza o cadastro do e-mail dele, sem ser gasto (BE-182).
    const toWorkspace = db.invitations.some(
      (i) => i.token === code && i.email === email && !i.accepted_by && i.expires_at > now(),
    );
    const invited =
      toWorkspace || (invitedEmail !== undefined && (invitedEmail ?? email) === email);
    if (mode === 'closed' || (mode === 'invite' && !invited)) {
      return errorResponse(403, 'REGISTRATION_NOT_ALLOWED');
    }
    if (db.users.some((u) => u.email === email)) {
      return errorResponse(409, 'EMAIL_TAKEN', [{ field: 'email', issue: 'users_email_key' }]);
    }
    delete invites[code];
    // bootstrap_user (BE-003): usuário, workspace pessoal, membro owner e a pessoa "eu".
    const user: DbUser = {
      id: nextId('user'),
      email,
      display_name: body.data.display_name,
      locale: 'pt-BR',
      timezone: 'America/Sao_Paulo',
      email_verified_at: null,
      is_demo: false,
      password: body.data.password,
    };
    const ws = nextId('workspace');
    db.users.push(user);
    db.workspaces.push({ id: ws, name: 'Minhas finanças', currency: 'BRL', created_at: now() });
    db.members.push({ workspace_id: ws, user_id: user.id, role: 'owner' });
    db.people.push({ ...makePerson({ name: user.display_name, is_self: true }), workspace_id: ws });
    db.emailVerifications[`confirma-${user.id}`] = user.id;
    db.auth = { signedIn: true, userId: user.id };
    return created(authBody(user), '/v1/me');
  }),

  http.post(apiUrl('/v1/auth/login'), async ({ request }) => {
    const body = await parseBody(request, loginSchema);
    if ('error' in body) return body.error;
    const email = body.data.email.toLowerCase();
    if ((db.loginFailures[email] ?? 0) >= LOGIN_MAX_FAILURES) {
      const res = errorResponse(429, 'RATE_LIMITED');
      res.headers.set('Retry-After', String(LOGIN_LOCK_SECONDS));
      return res;
    }
    const user = db.users.find((u) => u.email === email && u.password === body.data.password);
    if (!user) {
      db.loginFailures[email] = (db.loginFailures[email] ?? 0) + 1;
      return errorResponse(401, 'INVALID_CREDENTIALS');
    }
    delete db.loginFailures[email];
    db.auth = { signedIn: true, userId: user.id };
    return HttpResponse.json(authBody(user));
  }),

  // O link iria por e-mail: nos mocks, o token fica em `db.passwordResets`.
  http.post(apiUrl('/v1/auth/password/forgot'), async ({ request }) => {
    const body = await parseBody(request, forgotPasswordSchema);
    if ('error' in body) return body.error;
    const email = body.data.email.toLowerCase();
    const user = db.users.find((u) => u.email === email);
    if (user) db.passwordResets = { [`token-de-${user.display_name.toLowerCase()}`]: user.id };
    return new HttpResponse(null, { status: 202 });
  }),

  http.post(apiUrl('/v1/auth/password/reset'), async ({ request }) => {
    const body = await parseBody(request, resetPasswordSchema);
    if ('error' in body) return body.error;
    const user = db.users.find((u) => u.id === db.passwordResets[body.data.token]);
    if (!user) return errorResponse(400, 'INVALID_TOKEN');
    delete db.passwordResets[body.data.token];
    user.password = body.data.new_password;
    user.email_verified_at ??= now();
    delete db.loginFailures[user.email];
    if (db.auth.userId === user.id) db.auth.signedIn = false;
    return noContent();
  }),

  // Repetir o link de um e-mail já confirmado também dá `204` (BE-148).
  http.post(apiUrl('/v1/auth/email/verify'), async ({ request }) => {
    const body = await parseBody(request, verifyEmailSchema);
    if ('error' in body) return body.error;
    const user = db.users.find((u) => u.id === db.emailVerifications[body.data.token]);
    if (!user) return errorResponse(400, 'INVALID_TOKEN');
    user.email_verified_at ??= now();
    return noContent();
  }),

  http.post(apiUrl('/v1/auth/refresh'), ({ request }) => {
    const csrf = missingCsrfHeader(request);
    if (csrf) return csrf;
    const user = db.users.find((u) => u.id === db.auth.userId);
    if (!db.auth.signedIn || !user) return errorResponse(401, 'INVALID_REFRESH_TOKEN');
    return HttpResponse.json({
      access_token: tokenFor(user.id),
      token_type: 'Bearer',
      expires_in: 900,
    });
  }),

  http.post(apiUrl('/v1/auth/logout'), async ({ request }) => {
    const csrf = missingCsrfHeader(request);
    if (csrf) return csrf;
    const body = await parseBody(request, logoutSchema, { optional: true });
    if ('error' in body) return body.error;
    db.auth.signedIn = false;
    return noContent();
  }),
];
