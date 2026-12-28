import type { SplitRule } from '@/features/split-rules/types';
import type { TransactionShare } from '@/features/transactions/types';
import { splitAmount, weightsFromRule } from '@/lib/split';
import { HttpResponse } from 'msw';
import type { z } from '@/lib/zod';
import type { ApiErrorDetail } from '@/api/errors';
import { config } from '@/config';
import type { Role } from '@/features/auth/types';
import { db, inWorkspace, type DbUser } from '../db';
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
  TOO_MANY_ACCOUNTS: 'Este navegador já está com 5 contas.',
  OPEN_CYCLE_EXISTS: 'Já existe um ciclo atual.',
  CYCLE_OVERLAP: 'As datas se sobrepõem a outro ciclo.',
  REFERENCE_MONTH_TAKEN: 'Já existe um ciclo para esse mês.',
  CYCLE_CLOSED: 'O ciclo está fechado.',
  CONFLICT: 'Conflito.',
  INVALID_REFERENCE: 'Referência inválida.',
  BUSINESS_RULE: 'Regra de negócio.',
  RATE_LIMITED: 'Muitas tentativas.',
  WORKSPACE_ARCHIVED: 'Este espaço está arquivado.',
  LAST_WORKSPACE: 'É o seu único espaço ativo.',
  ALREADY_MEMBER: 'Essa pessoa já tem acesso.',
  INVITATION_EMAIL_MISMATCH: 'O convite é para outro e-mail.',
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
 * `404 WORKSPACE_NOT_FOUND`, papel insuficiente `403 FORBIDDEN`, escrita em espaço arquivado `409
 * WORKSPACE_ARCHIVED` (BE-180).
 */
export function access(
  request: Request,
  ws: unknown,
  minRole: Role = 'viewer',
  { evenArchived = false } = {},
): Access {
  const user = userFromRequest(request);
  if (!user) return { error: errorResponse(401, 'UNAUTHENTICATED') };
  const member = db.members.find((m) => m.workspace_id === ws && m.user_id === user.id);
  if (!member) return { error: errorResponse(404, 'WORKSPACE_NOT_FOUND') };
  if (ROLE_LEVEL[member.role] < ROLE_LEVEL[minRole]) {
    return { error: errorResponse(403, 'FORBIDDEN') };
  }
  const archived = db.workspaces.find((w) => w.id === ws)?.archived_at;
  if (archived && request.method !== 'GET' && !evenArchived) {
    return { error: errorResponse(409, 'WORKSPACE_ARCHIVED') };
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

type ShareInput = { person_id: string; amount_cents: number };

/** Partes manuais conferidas (BE-071), com o nome de cada pessoa, ou a resposta de erro. */
export function manualShares(
  ws: string,
  input: readonly ShareInput[],
  amountCents: number,
): TransactionShare[] | Response {
  const people = inWorkspace(db.people, ws);
  const shares: TransactionShare[] = [];
  for (const share of input) {
    const person = people.find((p) => p.id === share.person_id);
    if (!person)
      return errorResponse(422, 'INVALID_REFERENCE', [{ field: 'shares', issue: 'not_found' }]);
    if (person.archived_at) return businessRule('person_archived');
    if (person.is_self) return businessRule('self_in_shares');
    if (Math.sign(share.amount_cents) !== Math.sign(amountCents)) return businessRule('share_sign');
    shares.push({ ...share, person_name: person.name });
  }
  const sum = shares.reduce((acc, s) => acc + s.amount_cents, 0);
  if (Math.abs(sum) > Math.abs(amountCents)) return businessRule('shares_exceed_amount');
  return shares;
}

interface TemplateSplit {
  split_rule_id: string | null;
  shares: TransactionShare[];
}

/**
 * A divisão de um parcelamento ou recorrente depois do `POST` (sem `current`) ou do `PATCH`
 * (BE-169): partes substituem a regra, uma regra apaga as partes.
 */
export function templateSplit(
  ws: string,
  input: { split_rule_id?: string | null | undefined; shares?: ShareInput[] | undefined },
  amountCents: number,
  current: TemplateSplit = { split_rule_id: null, shares: [] },
): TemplateSplit | Response {
  if (input.split_rule_id && input.shares?.length) return businessRule('split_and_shares');
  const kept = input.shares === undefined ? current.split_rule_id : null;
  const ruleId = input.split_rule_id === undefined ? kept : input.split_rule_id;
  if (ruleId) return { split_rule_id: ruleId, shares: [] };
  const shares = manualShares(ws, input.shares ?? current.shares.map(stripName), amountCents);
  return shares instanceof Response ? shares : { split_rule_id: null, shares };
}
const stripName = ({ person_id, amount_cents }: TransactionShare) => ({ person_id, amount_cents });

/**
 * Partes de um lançamento gerado: pela regra ou pelas partes manuais. `baseCents` é o valor a que
 * elas se referem; com outro valor (a primeira parcela diferente), a mesma proporção.
 */
export function generatedShares(
  ws: string,
  split: TemplateSplit,
  baseCents: number,
  amountCents: number = baseCents,
): TransactionShare[] {
  if (split.split_rule_id) {
    return ruleShares(
      inWorkspace(db.splitRules, ws).find((r) => r.id === split.split_rule_id),
      amountCents,
    );
  }
  return split.shares.map((s) => ({
    ...s,
    amount_cents: Math.round((s.amount_cents * amountCents) / baseCents),
  }));
}
