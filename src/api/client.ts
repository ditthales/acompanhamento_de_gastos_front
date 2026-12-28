import { config } from '@/config';
import { ptBR } from '@/i18n/pt-BR';
import { ApiError, isApiError, isApiErrorBody } from './errors';

/**
 * Ponte com a sessão (FE-003). O cliente não importa a sessão, para não criar dependência
 * circular: a sessão se registra aqui com `registerSession`.
 */
export interface SessionBridge {
  /** Access token em memória, ou `null` sem sessão. */
  getAccessToken(): string | null;
  /** Renova o access token (`POST /v1/auth/refresh`). Rejeita com o erro da API se não conseguir. */
  refresh(): Promise<void>;
  /** Apaga a sessão local (chamado quando a renovação recebe `401`). */
  clear(): void;
  /** Muda quando a sessão começa, acaba ou troca de conta (FE-172). */
  generation?(): number;
}

const noSession: SessionBridge = {
  getAccessToken: () => null,
  refresh: () => Promise.reject(unauthenticated()),
  clear: () => undefined,
};

function unauthenticated(requestId?: string) {
  return new ApiError({
    status: 401,
    code: 'UNAUTHENTICATED',
    message: ptBR.apiErrors.codes.UNAUTHENTICATED,
    requestId,
  });
}

const networkError = () =>
  new ApiError({ status: 0, code: 'NETWORK', message: ptBR.apiErrors.codes.NETWORK });

let session: SessionBridge = noSession;
let refreshing: { promise: Promise<void>; generation: number | undefined } | null = null;

/** Registra a sessão. Devolve uma função que desfaz o registro. */
export function registerSession(bridge: SessionBridge): () => void {
  session = bridge;
  return () => {
    if (session === bridge) session = noSession;
  };
}

export type QueryValue = string | number | boolean | null | undefined;
export type QueryParams = Record<string, QueryValue | readonly QueryValue[]>;

export interface RequestOptions {
  body?: unknown;
  query?: QueryParams;
  signal?: AbortSignal;
  /** No lugar do token da sessão: confere uma conta antes de abri-la (FE-172). Não renova. */
  token?: string;
}

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

const AUTH_PREFIX = '/v1/auth/';
/** Rotas que o backend recusa sem `X-Requested-With: fetch` (BE-013, BE-014, BE-212). */
const CSRF_PATHS = new Set(['/v1/auth/refresh', '/v1/auth/logout', '/v1/auth/accounts']);

/** `{ a: ['x', 'y'], b: undefined, c: 1 }` → `?a=x&a=y&c=1` (listas repetem a chave). */
export function buildQuery(query: QueryParams | undefined): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [key, raw] of Object.entries(query)) {
    const values = Array.isArray(raw) ? (raw as readonly QueryValue[]) : [raw as QueryValue];
    for (const value of values) {
      if (value === undefined || value === null) continue;
      params.append(key, String(value));
    }
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}

function buildHeaders(path: string, hasBody: boolean, token = session.getAccessToken()): Headers {
  const headers = new Headers({ Accept: 'application/json' });
  if (hasBody) headers.set('Content-Type', 'application/json');
  if (path.startsWith(AUTH_PREFIX)) {
    if (CSRF_PATHS.has(path)) headers.set('X-Requested-With', 'fetch');
  } else if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return headers;
}

function parseRetryAfter(res: Response): number | undefined {
  const header = res.headers.get('Retry-After');
  if (header === null) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds);
  const date = Date.parse(header);
  return Number.isNaN(date) ? undefined : Math.max(0, Math.ceil((date - Date.now()) / 1000));
}

async function toApiError(res: Response): Promise<ApiError> {
  const body: unknown = await res.json().catch(() => undefined);
  const headerRequestId = res.headers.get('X-Request-Id') ?? undefined;
  if (!isApiErrorBody(body)) {
    // Resposta de erro sem o formato da API (proxy, gateway, página HTML).
    return new ApiError({
      status: res.status,
      code: 'NETWORK',
      message: ptBR.apiErrors.codes.NETWORK,
      requestId: headerRequestId,
    });
  }
  const { code, message, details, request_id } = body.error;
  return new ApiError({
    status: res.status,
    code,
    message,
    details,
    requestId: request_id ?? headerRequestId,
    retryAfter: parseRetryAfter(res),
  });
}

async function send(method: HttpMethod, path: string, options: RequestOptions): Promise<Response> {
  const hasBody = options.body !== undefined;
  try {
    return await fetch(`${config.apiUrl}${path}${buildQuery(options.query)}`, {
      method,
      headers: buildHeaders(path, hasBody, options.token),
      body: hasBody ? JSON.stringify(options.body) : undefined,
      credentials: path.startsWith(AUTH_PREFIX) ? 'include' : 'same-origin',
      signal: options.signal,
    });
  } catch (cause) {
    // Cancelamento segue como está, para o TanStack Query reconhecer.
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause;
    // A mensagem de uma tela que nunca foi aberta com internet (FE-156).
    if (method === 'GET' && !navigator.onLine) {
      throw new ApiError({
        status: 0,
        code: 'NOT_SAVED',
        message: ptBR.apiErrors.codes.NOT_SAVED,
      });
    }
    throw networkError();
  }
}

/** Uma renovação por vez: requisições simultâneas com `TOKEN_EXPIRED` esperam a mesma. */
function refreshOnce(): Promise<void> {
  const generation = session.generation?.();
  if (refreshing && refreshing.generation === generation) return refreshing.promise;
  const own = {
    generation,
    promise: session.refresh().finally(() => {
      if (refreshing === own) refreshing = null;
    }),
  };
  refreshing = own;
  return own.promise;
}

/**
 * A conta desta aba mudou com o pedido no caminho (FE-172): repeti-lo usaria o token da outra pessoa, e a
 * resposta cairia nas telas dela. As rotas de sessão ficam de fora, porque são elas que mudam a conta.
 */
function assertSameSession(generation: number | undefined, path: string, options: RequestOptions) {
  if (path.startsWith(AUTH_PREFIX) || options.token !== undefined) return;
  if (session.generation?.() !== generation) throw unauthenticated();
}

async function parse<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/**
 * Chama a API e devolve a resposta `2xx`. `401 TOKEN_EXPIRED` fora de `/v1/auth/*` renova a sessão uma vez e repete a
 * requisição. Se a renovação receber `401`, limpa a sessão e lança `UNAUTHENTICATED`; se o servidor
 * não responder, lança o erro da renovação e a sessão continua (FE-103). Se a conta mudar no caminho, lança
 * `UNAUTHENTICATED` sem repetir nada (FE-172).
 */
async function request(
  method: HttpMethod,
  path: string,
  options: RequestOptions,
): Promise<Response> {
  const token = session.getAccessToken();
  const generation = session.generation?.();
  let res = await send(method, path, options);

  if (!res.ok) {
    const error = await toApiError(res);
    const canRefresh =
      error.status === 401 &&
      error.code === 'TOKEN_EXPIRED' &&
      !path.startsWith(AUTH_PREFIX) &&
      options.token === undefined;
    if (!canRefresh) throw error;
    assertSameSession(generation, path, options);

    try {
      // Ao voltar para o app, várias consultas vencem juntas: a que responder depois da renovação só repete.
      if (session.getAccessToken() === token) await refreshOnce();
    } catch (refreshError) {
      assertSameSession(generation, path, options);
      if (!isApiError(refreshError) || refreshError.status !== 401) throw refreshError;
      session.clear();
      throw unauthenticated(error.requestId);
    }
    assertSameSession(generation, path, options);
    res = await send(method, path, options);
    if (!res.ok) throw await toApiError(res);
  }

  return res;
}

/** Chama a API e lê o JSON da resposta. */
export async function apiFetch<T>(
  method: HttpMethod,
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const generation = session.generation?.();
  const body = await parse<T>(await request(method, path, options));
  assertSameSession(generation, path, options);
  return body;
}

export interface DownloadedFile {
  blob: Blob;
  /** Nome no `Content-Disposition`, ou `null` se o navegador não o vê. */
  filename: string | null;
}

/**
 * Baixa um arquivo (FE-114). `onProgress` recebe os bytes até agora; o total não é conhecido, porque
 * o servidor envia em partes. Conexão cortada no meio lança `NETWORK`: nunca volta um arquivo incompleto.
 */
async function download(
  path: string,
  { onProgress, ...options }: Options & { onProgress?: (bytes: number) => void } = {},
): Promise<DownloadedFile> {
  const res = await request('GET', path, options);
  const type = res.headers.get('Content-Type') ?? 'application/octet-stream';
  const filename = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1];
  const parts: BlobPart[] = [];
  try {
    const reader = res.body?.getReader();
    let bytes = 0;
    for (let part = await reader?.read(); part?.value; part = await reader?.read()) {
      parts.push(part.value);
      bytes += part.value.byteLength;
      onProgress?.(bytes);
    }
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause;
    throw networkError();
  }
  return { blob: new Blob(parts, { type }), filename: filename ?? null };
}

type Options = Omit<RequestOptions, 'body'>;

/** Atalhos de `apiFetch`. */
export const api = {
  get: <T>(path: string, options?: Options) => apiFetch<T>('GET', path, options),
  post: <T>(path: string, body?: unknown, options?: Options) =>
    apiFetch<T>('POST', path, { ...options, body }),
  put: <T>(path: string, body?: unknown, options?: Options) =>
    apiFetch<T>('PUT', path, { ...options, body }),
  patch: <T>(path: string, body?: unknown, options?: Options) =>
    apiFetch<T>('PATCH', path, { ...options, body }),
  delete: <T = void>(path: string, options?: RequestOptions) =>
    apiFetch<T>('DELETE', path, options),
  download,
};
