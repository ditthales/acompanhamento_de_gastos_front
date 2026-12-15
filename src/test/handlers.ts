import { http, HttpResponse, type RequestHandler } from 'msw';
import { config } from '@/config';
import type { AuthResponse, MeResponse } from '@/features/auth/types';
import type { Cycle, CycleDetail } from '@/features/cycles/types';
import type { WorkspaceDetail } from '@/features/workspace/api';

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

/** Workspace padrão do usuário mockado. */
export const MOCK_WS = mockMe.default_workspace_id;

/** Ciclo com os campos do contrato (objeto Ciclo, BE-050). O FE-007 leva para as fábricas. */
export function makeCycle(overrides: Partial<Cycle> & Pick<Cycle, 'id'>): Cycle {
  return {
    label: 'dez-26-jan-27',
    reference_month: '2026-12-01',
    start_date: '2026-12-05',
    end_date: '2027-01-04',
    status: 'planned',
    notes: null,
    created_at: '2026-12-05T10:00:00Z',
    closed_at: null,
    ...overrides,
  };
}

/** Os 3 ciclos dos mocks: um fechado, o atual e um planejado. */
function defaultCycles(): Cycle[] {
  return [
    makeCycle({
      id: 'e4000000-0000-4000-8000-000000000001',
      label: 'nov-dez-26',
      reference_month: '2026-11-01',
      start_date: '2026-11-05',
      end_date: '2026-12-04',
      status: 'closed',
      closed_at: '2026-12-05T09:00:00Z',
    }),
    makeCycle({
      id: 'e4000000-0000-4000-8000-000000000002',
      label: 'dez-26-jan-27',
      reference_month: '2026-12-01',
      start_date: '2026-12-05',
      end_date: '2027-01-04',
      status: 'open',
    }),
    makeCycle({
      id: 'e4000000-0000-4000-8000-000000000003',
      label: 'jan-fev-27',
      reference_month: '2027-01-01',
      start_date: '2027-01-05',
      end_date: '2027-02-04',
      status: 'planned',
    }),
  ];
}

/** Ciclos do workspace mockado, em memória. Os testes trocam com `setMockCycles`. */
export const mockCycles: { items: Cycle[] } = { items: defaultCycles() };
export function setMockCycles(items: Cycle[]): void {
  mockCycles.items = items.map((c) => ({ ...c }));
}
export function resetMockCycles(): void {
  mockCycles.items = defaultCycles();
}

const newestFirst = () =>
  [...mockCycles.items].sort((a, b) => b.reference_month.localeCompare(a.reference_month));

const notAuthenticated = (request: Request) =>
  request.headers.get('Authorization') !== `Bearer ${MOCK_ACCESS_TOKEN}`
    ? errorResponse(401, 'UNAUTHENTICATED', 'Não autenticado.')
    : null;

const notFound = () => errorResponse(404, 'NOT_FOUND', 'Recurso não encontrado.');

/** `GET {ws}` (BE-021) e as rotas de ciclo usadas pela moldura (BE-050, BE-053, BE-057). */
export const workspaceHandlers: RequestHandler[] = [
  http.get(apiUrl('/v1/workspaces/:ws'), ({ request, params }) => {
    const denied = notAuthenticated(request);
    if (denied) return denied;
    const ws = mockMe.workspaces.find((w) => w.id === params.ws);
    if (!ws) return notFound();
    const body: WorkspaceDetail = {
      ...ws,
      created_at: '2026-12-01T12:00:00Z',
      accounts_count: 6,
      people_count: 3,
      cycles_count: mockCycles.items.length,
      open_cycle_id: mockCycles.items.find((c) => c.status === 'open')?.id ?? null,
    };
    return HttpResponse.json(body);
  }),

  http.get(apiUrl('/v1/workspaces/:ws/cycles'), ({ request, params }) => {
    const denied = notAuthenticated(request);
    if (denied) return denied;
    if (params.ws !== MOCK_WS) return notFound();
    const limit = Number(new URL(request.url).searchParams.get('limit') ?? 24);
    return HttpResponse.json({ items: newestFirst().slice(0, limit) });
  }),

  http.get(apiUrl('/v1/workspaces/:ws/cycles/:id'), ({ request, params }) => {
    const denied = notAuthenticated(request);
    if (denied) return denied;
    const sorted = newestFirst();
    const index = sorted.findIndex((c) => c.id === params.id);
    if (params.ws !== MOCK_WS || index < 0) return notFound();
    const body: CycleDetail = {
      ...sorted[index]!,
      previous_id: sorted[index + 1]?.id ?? null,
      next_id: sorted[index - 1]?.id ?? null,
    };
    return HttpResponse.json(body);
  }),

  http.post(apiUrl('/v1/workspaces/:ws/cycles/:id/reopen'), ({ request, params }) => {
    const denied = notAuthenticated(request);
    if (denied) return denied;
    const cycle = mockCycles.items.find((c) => c.id === params.id);
    if (params.ws !== MOCK_WS || !cycle) return notFound();
    if (cycle.status !== 'closed') {
      return errorResponse(422, 'BUSINESS_RULE', 'Regra de negócio.', 'not_closed');
    }
    cycle.status = 'planned';
    cycle.closed_at = null;
    return HttpResponse.json(cycle);
  }),
];

/** Handlers da API mockada, compartilhados pelo navegador e pelos testes. O FE-007 completa. */
export const handlers: RequestHandler[] = [...authHandlers, ...workspaceHandlers];
