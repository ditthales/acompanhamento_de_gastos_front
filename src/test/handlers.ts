import { http, HttpResponse, type RequestHandler } from 'msw';
import { config } from '@/config';
import type { AuthResponse, MeResponse } from '@/features/auth/types';

/** URL completa de um caminho da API, como o cliente (FE-002) monta. */
export const apiUrl = (path: string) => `${config.apiUrl}${path}`;

/** Token que o refresh mockado devolve. */
export const MOCK_ACCESS_TOKEN = 'mock-access-token';

/** Usuário de `GET /v1/me` (BE-015), com um workspace próprio e um compartilhado como leitor. */
export const mockMe: MeResponse = {
  id: '9b2f6c1e-3a4d-4e5f-8a6b-7c8d9e0f1a2b',
  email: 'ana@exemplo.com',
  display_name: 'Ana',
  locale: 'pt-BR',
  timezone: 'America/Sao_Paulo',
  workspaces: [
    {
      id: '4c1d2e3f-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
      name: 'Minhas finanças',
      currency: 'BRL',
      role: 'owner',
    },
    {
      id: '7e8f9a0b-1c2d-4e3f-8a4b-5c6d7e8f9a0b',
      name: 'Finanças da família',
      currency: 'BRL',
      role: 'viewer',
    },
  ],
  default_workspace_id: '4c1d2e3f-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
};

/** Resposta de login/cadastro (BE-011, BE-012) para o mesmo usuário. */
export const mockAuthResponse: AuthResponse = {
  access_token: MOCK_ACCESS_TOKEN,
  token_type: 'Bearer',
  expires_in: 900,
  user: {
    id: mockMe.id,
    email: mockMe.email,
    display_name: mockMe.display_name,
    locale: mockMe.locale,
    timezone: mockMe.timezone,
  },
  default_workspace_id: mockMe.default_workspace_id,
};

/**
 * Estado do "cookie de refresh" mockado. Começa logado, para o app abrir direto com os mocks;
 * o logout desliga. Os testes voltam ao padrão com `resetMockAuth()` (no setup).
 */
export const mockAuth = { signedIn: true };
export function resetMockAuth(): void {
  mockAuth.signedIn = true;
}

function errorResponse(status: number, code: string, message: string, issue?: string) {
  return HttpResponse.json(
    {
      error: {
        code,
        message,
        ...(issue ? { details: [{ issue }] } : {}),
        request_id: 'mock',
      },
    },
    { status },
  );
}

const missingCsrfHeader = (request: Request) =>
  request.headers.get('X-Requested-With') !== 'fetch'
    ? errorResponse(
        400,
        'VALIDATION_ERROR',
        'Alguns campos são inválidos.',
        'missing X-Requested-With',
      )
    : null;

/** Rotas de sessão (BE-013, BE-014, BE-015), com as mesmas exigências do backend. */
export const authHandlers: RequestHandler[] = [
  http.post(apiUrl('/v1/auth/refresh'), ({ request }) => {
    const csrf = missingCsrfHeader(request);
    if (csrf) return csrf;
    if (!mockAuth.signedIn) {
      return errorResponse(401, 'INVALID_REFRESH_TOKEN', 'Sessão inválida.');
    }
    return HttpResponse.json({
      access_token: MOCK_ACCESS_TOKEN,
      token_type: 'Bearer',
      expires_in: 900,
    });
  }),

  http.post(apiUrl('/v1/auth/logout'), ({ request }) => {
    const csrf = missingCsrfHeader(request);
    if (csrf) return csrf;
    mockAuth.signedIn = false;
    return new HttpResponse(null, { status: 204 });
  }),

  http.get(apiUrl('/v1/me'), ({ request }) => {
    if (request.headers.get('Authorization') !== `Bearer ${MOCK_ACCESS_TOKEN}`) {
      return errorResponse(401, 'UNAUTHENTICATED', 'Não autenticado.');
    }
    return HttpResponse.json(mockMe);
  }),
];

/** Handlers da API mockada, compartilhados pelo navegador e pelos testes. O FE-007 completa. */
export const handlers: RequestHandler[] = [...authHandlers];
