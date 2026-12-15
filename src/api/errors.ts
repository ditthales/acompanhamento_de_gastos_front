import { ptBR } from '@/i18n/pt-BR';

/** Um item de `details` no corpo de erro (BE-005). Em validação, `field` usa caminho com ponto. */
export interface ApiErrorDetail {
  field?: string;
  issue: string;
  [key: string]: unknown;
}

/**
 * Corpo de toda resposta de erro da API (BE-005). Escrito à mão porque o `openapi.json` do
 * backend ainda não publica o schema de erro; trocar pelo tipo gerado quando publicar.
 */
export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: ApiErrorDetail[];
    request_id?: string;
  };
}

/** Códigos que só o cliente produz. */
export type ClientErrorCode = 'NETWORK' | 'UNAUTHENTICATED';

export interface ApiErrorInit {
  status: number;
  code: string;
  message: string;
  details?: ApiErrorDetail[];
  requestId?: string;
  /** Segundos até poder tentar de novo (cabeçalho `Retry-After`, em `429`). */
  retryAfter?: number;
}

/** Erro de qualquer chamada à API, já no formato do app. */
export class ApiError extends Error {
  override name = 'ApiError';
  readonly status: number;
  readonly code: string;
  readonly details: ApiErrorDetail[];
  readonly requestId: string | undefined;
  readonly retryAfter: number | undefined;

  constructor(init: ApiErrorInit) {
    super(init.message);
    this.status = init.status;
    this.code = init.code;
    this.details = init.details ?? [];
    this.requestId = init.requestId;
    this.retryAfter = init.retryAfter;
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}

export function isApiErrorBody(value: unknown): value is ApiErrorBody {
  if (typeof value !== 'object' || value === null || !('error' in value)) return false;
  const error = value.error;
  return (
    typeof error === 'object' &&
    error !== null &&
    typeof (error as { code?: unknown }).code === 'string'
  );
}

/** Mensagens extras que uma tela acrescenta às tabelas padrão. */
export interface ErrorMessageOverrides {
  issues?: Record<string, string>;
  codes?: Record<string, string>;
}

const codeMessages: Partial<Record<string, string>> = ptBR.apiErrors.codes;
const issueMessages: Partial<Record<string, string>> = ptBR.apiErrors.issues;
const fieldIssueMessages: Partial<Record<string, string>> = ptBR.apiErrors.fields;
const fieldCodeMessages: Partial<Record<string, string>> = ptBR.apiErrors.fieldCodes;

/** Códigos em que a mensagem mostra o `request_id` para o suporte. */
const SUPPORT_CODES = new Set(['INTERNAL', 'TIMEOUT', 'NETWORK']);

/**
 * Texto para mostrar ao usuário: primeiro `details[0].issue` (motivos de `422 BUSINESS_RULE`),
 * depois o `code`, por fim o `message` do servidor. Erro que não é da API vira a mensagem
 * genérica.
 */
export function errorMessage(error: unknown, overrides: ErrorMessageOverrides = {}): string {
  if (!isApiError(error)) return ptBR.apiErrors.codes.INTERNAL;

  const issue = error.details[0]?.issue;
  const byIssue = issue ? (overrides.issues?.[issue] ?? issueMessages[issue]) : undefined;
  const message =
    byIssue ?? overrides.codes?.[error.code] ?? codeMessages[error.code] ?? error.message;

  if (SUPPORT_CODES.has(error.code) && error.requestId) {
    return `${message} ${ptBR.apiErrors.supportCode.replace('{requestId}', error.requestId)}`;
  }
  return message;
}

/** Mensagem de um campo: tabela de `issue`, depois a do `code` (ex.: `DUPLICATE_NAME`). */
function fieldMessage(error: ApiError, detail: ApiErrorDetail, overrides: ErrorMessageOverrides) {
  return (
    overrides.issues?.[detail.issue] ??
    fieldIssueMessages[detail.issue] ??
    overrides.codes?.[error.code] ??
    fieldCodeMessages[error.code] ??
    ptBR.apiErrors.fields.invalid
  );
}

/** `participants/1/percent` ou `participants.1.percent` → `participants.1.percent` (React Hook Form). */
export function toFieldPath(field: string): string {
  return field.replace(/^\/+/, '').split(/[./]/).filter(Boolean).join('.');
}

/**
 * Liga os erros por campo (`details` com `field`) ao formulário, com o `setError` do React Hook
 * Form. Devolve quantos campos foram marcados: `0` quer dizer que a tela deve mostrar
 * `errorMessage()` em outro lugar.
 */
export function applyFieldErrors<Name extends string>(
  error: unknown,
  setError: (name: Name, error: { type: string; message: string }) => void,
  overrides: ErrorMessageOverrides = {},
): number {
  if (!isApiError(error)) return 0;
  let applied = 0;
  for (const detail of error.details) {
    if (!detail.field) continue;
    setError(toFieldPath(detail.field) as Name, {
      type: 'server',
      message: fieldMessage(error, detail, overrides),
    });
    applied += 1;
  }
  return applied;
}
