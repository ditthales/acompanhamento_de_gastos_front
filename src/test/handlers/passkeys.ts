import { http, HttpResponse, type RequestHandler } from 'msw';
import type { Passkey } from '@/features/passkeys/types';
import { db, type DbPasskey } from '../db';
import { nextId } from '../factories';
import { authBody } from './auth';
import { apiUrl, created, errorResponse, noContent, now, userFromRequest } from './shared';

const toBody = ({ id, name, created_at, last_used_at }: DbPasskey): Passkey => ({
  id,
  name,
  created_at,
  last_used_at,
});
interface Credential {
  credential: { id: string };
}

/** Chaves de acesso (BE-203). Os mocks não conferem a assinatura: o `id` da chave basta. */
export const passkeyHandlers: RequestHandler[] = [
  http.post(apiUrl('/v1/me/passkeys/options'), async ({ request }) => {
    const user = userFromRequest(request);
    if (!user) return errorResponse(401, 'UNAUTHENTICATED');
    const { password } = (await request.json()) as { password: string };
    if (password !== user.password) return errorResponse(401, 'INVALID_CREDENTIALS');
    return HttpResponse.json({
      challenge: 'ZGVzYWZpbw',
      rp: { id: 'localhost', name: 'Tudo Acertado' },
      user: { id: 'dXN1YXJpbw', name: user.email, displayName: user.display_name },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      timeout: 300_000,
      excludeCredentials: [],
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      attestation: 'none',
    });
  }),

  http.post(apiUrl('/v1/me/passkeys'), async ({ request }) => {
    const user = userFromRequest(request);
    if (!user) return errorResponse(401, 'UNAUTHENTICATED');
    const { name, credential } = (await request.json()) as Credential & { name: string };
    const passkey: DbPasskey = {
      id: nextId('passkey'),
      user_id: user.id,
      credential_id: credential.id,
      name,
      created_at: now(),
      last_used_at: null,
    };
    db.passkeys.unshift(passkey);
    return created(toBody(passkey), `/v1/me/passkeys/${passkey.id}`);
  }),

  http.get(apiUrl('/v1/me/passkeys'), ({ request }) => {
    const user = userFromRequest(request);
    if (!user) return errorResponse(401, 'UNAUTHENTICATED');
    return HttpResponse.json({
      data: db.passkeys.filter((p) => p.user_id === user.id).map(toBody),
    });
  }),

  http.patch(apiUrl('/v1/me/passkeys/:id'), async ({ request, params }) => {
    const user = userFromRequest(request);
    if (!user) return errorResponse(401, 'UNAUTHENTICATED');
    const passkey = db.passkeys.find((p) => p.id === params.id && p.user_id === user.id);
    if (!passkey) return errorResponse(404, 'NOT_FOUND');
    passkey.name = ((await request.json()) as { name: string }).name;
    return HttpResponse.json(toBody(passkey));
  }),

  http.delete(apiUrl('/v1/me/passkeys/:id'), ({ request, params }) => {
    const user = userFromRequest(request);
    if (!user) return errorResponse(401, 'UNAUTHENTICATED');
    const index = db.passkeys.findIndex((p) => p.id === params.id && p.user_id === user.id);
    if (index < 0) return errorResponse(404, 'NOT_FOUND');
    db.passkeys.splice(index, 1);
    return noContent();
  }),

  http.post(apiUrl('/v1/auth/passkey/options'), () =>
    HttpResponse.json({
      challenge: 'ZGVzYWZpbw',
      rpId: 'localhost',
      timeout: 300_000,
      userVerification: 'required',
    }),
  ),

  http.post(apiUrl('/v1/auth/passkey/login'), async ({ request }) => {
    const { credential } = (await request.json()) as Credential;
    const passkey = db.passkeys.find((p) => p.credential_id === credential.id);
    const user = db.users.find((u) => u.id === passkey?.user_id);
    if (!passkey || !user) return errorResponse(401, 'INVALID_PASSKEY');
    passkey.last_used_at = now();
    db.auth = { signedIn: true, userId: user.id };
    return HttpResponse.json(authBody(user));
  }),
];
