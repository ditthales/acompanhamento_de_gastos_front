import type { SplitRule } from '@/features/split-rules/types';
import type { TransactionShare } from '@/features/transactions/types';
import { splitAmount, weightsFromRule } from '@/lib/split';
import { HttpResponse } from 'msw';
import type { z } from '@/lib/zod';
import type { ApiErrorDetail } from '@/api/errors';
import { config } from '@/config';
import type { Role } from '@/features/auth/types';
import { db, type DbUser } from '../db';
import { MOCK_ACCESS_TOKEN, SEED } from '../seed';

/** URL completa de um caminho da API, como o cliente (FE-002) monta. */
export const apiUrl = (path: string) => `${config.apiUrl}${path}`;

/** URL de uma rota do workspace: `wsUrl('/cycles/:id')` → `…/v1/workspaces/:ws/cycles/:id`. */
export const wsUrl = (path = '') => apiUrl(`/v1/workspaces/:ws${path}`);

/** Mensagens do catálogo de erros (BE-005), para os erros que os mocks devolvem. */
const MESSAGES: Record<string, string> = {
  VALIDATION_ERROR: 'Alguns campos são inválidos.',
  UNAUTHENTICATED: 'Não autenticado.',
  TOKEN_EXPIRED: 'Sessão expirada.',
  INVALID_CREDENTIALS: 'E-mail ou senha incorretos.',
  INVALID_REFRESH_TOKEN: 'Sessão inválida.',
  FORBIDDEN: 'Você não tem permissão para isso.',
  WORKSPACE_NOT_FOUND: 'Espaço não encontrado.',
  NOT_FOUND: 'Recurso não encontrado.',
  DUPLICATE_ID: 'Esse id já existe.',
  DUPLICATE_NAME: 'Já existe um item com esse nome.',
  DUPLICATE_CODE: 'Já existe um item com esse código.',
  INVALID_TOKEN: 'Este link não vale mais. Peça outro.',
  REGISTRATION_NOT_ALLOWED: 'O cadastro é só por convite, e este não vale.',
  EMAIL_TAKEN: 'Este e-mail já tem conta.',
  OPEN_CYCLE_EXISTS: 'Já existe um ciclo atual.',
  CYCLE_OVERLAP: 'As datas se sobrepõem a outro ciclo.',
  REFERENCE_MONTH_TAKEN: 'Já existe um ciclo para esse mês.',
  CYCLE_CLOSED: 'O ciclo está fechado.',
  CONFLICT: 'Conflito.',
  INVALID_REFERENCE: 'Referência inválida.',
  BUSINESS_RULE: 'Regra de negócio.',
  RATE_LIMITED: 'Muitas tentativas.',
  LAST_OWNER: 'Um espaço compartilhado ficaria sem dono.',
  INTERNAL: 'Erro interno.',
  TIMEOUT: 'Tempo esgotado.',
};

/** Corpo de erro no formato único da API (BE-005), com `X-Request-Id`. */
export function errorResponse(
  status: number,
  code: string,
  details?: ApiErrorDetail[],
  message: string = MESSAGES[code] ?? code,
) {
  return HttpResponse.json(
    { error: { code, message, ...(details ? { details } : {}), request_id: 'mock' } },
    { status, headers: { 'X-Request-Id': 'mock' } },
  );
}

/** `422 BUSINESS_RULE` com um `issue`. */
export const businessRule = (issue: string, extra: Record<string, unknown> = {}) =>
  errorResponse(422, 'BUSINESS_RULE', [{ issue, ...extra }]);

export const notFound = () => errorResponse(404, 'NOT_FOUND');

/** `201 Created` com o recurso e o cabeçalho `Location`. */
export function created(body: object, location: string) {
  return HttpResponse.json(body, { status: 201, headers: { Location: location } });
}

export const noContent = () => new HttpResponse(null, { status: 204 });

/** Token de acesso de um usuário. A Ana usa o fixo; contas criadas nos mocks ganham um próprio. */
export const tokenFor = (userId: string) =>
  userId === SEED.user ? MOCK_ACCESS_TOKEN : `${MOCK_ACCESS_TOKEN}.${userId}`;

/** Usuário do `Authorization: Bearer …`, ou `null`. */
export function userFromRequest(request: Request): DbUser | null {
  const header = request.headers.get('Authorization') ?? '';
  return db.users.find((u) => header === `Bearer ${tokenFor(u.id)}`) ?? null;
}

const ROLE_LEVEL: Record<Role, number> = { viewer: 0, editor: 1, owner: 2 };

export type Access = { user: DbUser; role: Role; ws: string } | { error: Response };

/**
 * Confere token, workspace e papel mínimo, como o backend: sem token `401`, workspace alheio
 * `404 WORKSPACE_NOT_FOUND`, papel insuficiente `403 FORBIDDEN`.
 */
export function access(request: Request, ws: unknown, minRole: Role = 'viewer'): Access {
  const user = userFromRequest(request);
  if (!user) return { error: errorResponse(401, 'UNAUTHENTICATED') };
  const member = db.members.find((m) => m.workspace_id === ws && m.user_id === user.id);
  if (!member) return { error: errorResponse(404, 'WORKSPACE_NOT_FOUND') };
  if (ROLE_LEVEL[member.role] < ROLE_LEVEL[minRole]) {
    return { error: errorResponse(403, 'FORBIDDEN') };
  }
  return { user, role: member.role, ws: member.workspace_id };
}

export type Parsed<T> = { data: T } | { error: Response };

/**
 * Lê o corpo JSON e valida com o schema Zod do formulário. Fora do schema: `400
 * VALIDATION_ERROR` com um item de `details` por campo (caminho com ponto), como o backend.
 */
export async function parseBody<S extends z.ZodType>(
  request: Request,
  schema: S,
  { optional = false } = {},
): Promise<Parsed<z.infer<S>>> {
  const text = await request.text();
  let raw: unknown;
  try {
    raw = text === '' && optional ? {} : (JSON.parse(text) as unknown);
  } catch {
    return { error: errorResponse(400, 'VALIDATION_ERROR', [{ issue: 'invalid json' }]) };
  }
  const result = schema.safeParse(raw);
  if (result.success) return { data: result.data };
  const details = result.error.issues.map((issue) => ({
    ...(issue.path.length ? { field: issue.path.join('.') } : {}),
    issue: issue.message,
  }));
  return { error: errorResponse(400, 'VALIDATION_ERROR', details) };
}

export const now = () => new Date().toISOString();

/** Partes das outras pessoas num valor, pela regra: o mesmo rateio da API (BE-131), sem as de 0. */
export function ruleShares(
  rule: Pick<SplitRule, 'method' | 'participants'> | undefined,
  amountCents: number,
): TransactionShare[] {
  if (!rule) return [];
  const { shares } = splitAmount(amountCents, weightsFromRule(rule.method, rule.participants));
  return shares.flatMap((s, i) =>
    s.is_self || s.amount_cents === 0
      ? []
      : [
          {
            person_id: s.person_id,
            person_name: rule.participants[i]!.person_name,
            amount_cents: s.amount_cents,
          },
        ],
  );
}
