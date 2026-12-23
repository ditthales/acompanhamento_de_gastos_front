import { isApiError } from '@/api/errors';
import { config } from '@/config';
import { isChunkError } from './chunk-reload';

/** Corpo de `POST /v1/client-errors` (BE-144). */
export interface ClientError {
  message: string;
  stack?: string;
  route: string;
  release: string;
  request_id?: string;
}

/** Depois disto, a sessão já disse o que tinha a dizer. */
export const MAX_REPORTS = 10;
export const REPORTED_KEY = 'gastos:reported-errors';
/** O servidor aceita 8 KB por corpo. */
const MAX_MESSAGE = 500;
const MAX_STACK = 5_000;

/** Extensões do navegador rodam na página, mas não são o app. */
const EXTENSION = /\b(?:chrome|moz|safari|safari-web|ms-browser)-extension:/i;
/** `fetch` sem resposta no Chrome, no Firefox e no Safari. */
const FETCH_FAILED = /^(?:failed to fetch|networkerror when attempting|load failed)/i;
/** Erro de script de outra origem, sem nenhum detalhe, e um aviso inofensivo dos navegadores. */
const NOISE = /^(?:script error\.?$|resizeobserver loop)/i;

/** O que não é defeito do app: rede, resposta `4xx`, pedido cancelado, versão antiga, extensão. */
function isExpected(error: unknown): boolean {
  if (isApiError(error)) return error.status < 500;
  if (error instanceof DOMException && ['AbortError', 'TimeoutError'].includes(error.name)) {
    return true;
  }
  if (!(error instanceof Error)) return false;
  return (
    isChunkError(error) ||
    FETCH_FAILED.test(error.message) ||
    NOISE.test(error.message) ||
    EXTENSION.test(error.stack ?? '')
  );
}

/**
 * Tira da mensagem o que pode ser dado da pessoa: textos entre aspas, números, e-mails e endereços.
 * Entre aspas simples, um nome de código (`reading 'name'`) fica; o número de erro do React também.
 */
export function scrubMessage(message: string): string {
  return message
    .replace(/\bhttps?:\/\/\S+/g, (url) => /react\.dev\/errors\/\d+/.exec(url)?.[0] ?? '[url]')
    .replace(/[^\s"'<>(]+@[^\s"'<>)]+/g, '[email]')
    .replace(/"[^"]*"?|“[^”]*”?|`[^`]*`?/g, '[texto]')
    .replace(/'([^']*)'/g, (quoted, text: string) =>
      /^[A-Za-z_$][\w$]*$/.test(text) ? quoted : '[texto]',
    )
    .replace(/\b[A-Za-z0-9_-]{24,}(?:\.[\w-]+)*/g, '[código]')
    .replace(/(?<![#/\w])-?\d[\d.,:-]*/g, '[número]')
    .slice(0, MAX_MESSAGE);
}

/** Caminho sem `?` e `#`, com `:id` no lugar de todo trecho que não é nome de tela. */
export function scrubRoute(path: string): string {
  return path
    .split(/[?#]/)[0]!
    .split('/')
    .map((part) => (part === '' || /^[a-z-]{1,24}$/.test(part) ? part : ':id'))
    .join('/');
}

/**
 * Só as linhas de código da pilha: a primeira repete a mensagem, com o que ela tiver. O endereço do
 * site sai; fica `/assets/index-abc.js:1:234`.
 */
export function stackFrames(stack: string | undefined): string | undefined {
  const frames = (stack ?? '')
    .split('\n')
    .filter((line) => /:\d+:\d+\)?$/.test(line.trim()))
    .map((line) =>
      line.trim().replace(/https?:\/\/[^/\s)]+(\/[^\s)]*?)?(?=:\d+:\d+)/, (_, path?: string) => {
        const file = (path ?? '/').split(/[?#]/)[0]!;
        return file.startsWith('/assets/') ? file : scrubRoute(file);
      }),
    )
    .join('\n');
  return frames.slice(0, MAX_STACK) || undefined;
}

function describe(error: unknown): string {
  if (isApiError(error)) return `ApiError: ${error.status} ${error.code}`;
  if (error instanceof Error) return scrubMessage(`${error.name}: ${error.message}`);
  // Um valor qualquer pode ser justamente o texto que a pessoa digitou.
  return `Valor lançado que não é Error: ${error === null ? 'null' : typeof error}`;
}

export interface ReporterOptions {
  enabled: boolean;
  apiUrl: string;
  /** Commit no ar, o mesmo do `version.json`. */
  release: string;
}

/**
 * Envia erros do app para o log do servidor (FE-115), sem dado pessoal: cada um vai uma vez por
 * sessão do navegador, e no máximo {@link MAX_REPORTS}. Não usa o cliente HTTP, que renovaria a sessão.
 */
export function createErrorReporter({ enabled, apiUrl, release }: ReporterOptions) {
  let sent: string[] = [];

  /** `true` na primeira vez, e anota. Com o `sessionStorage` bloqueado, vale até recarregar. */
  function claim(key: string): boolean {
    try {
      const saved: unknown = JSON.parse(sessionStorage.getItem(REPORTED_KEY) ?? '[]');
      if (Array.isArray(saved) && saved.length >= sent.length) sent = saved.map(String);
    } catch {
      // Fica com o que está na memória.
    }
    if (sent.length >= MAX_REPORTS || sent.includes(key)) return false;
    sent = [...sent, key];
    try {
      sessionStorage.setItem(REPORTED_KEY, JSON.stringify(sent));
    } catch {
      // Bloqueado ou cheio.
    }
    return true;
  }

  function send(error: unknown): void {
    if (!enabled || isExpected(error)) return;
    const message = describe(error);
    const stack = error instanceof Error ? stackFrames(error.stack) : undefined;
    if (!claim(`${message} ${stack?.split('\n')[0] ?? ''}`)) return;
    const requestId = isApiError(error) ? error.requestId : undefined;
    const body: ClientError = {
      message,
      ...(stack && { stack }),
      route: scrubRoute(window.location.pathname),
      release,
      ...(requestId && { request_id: requestId }),
    };
    // Sem `Authorization` e sem renovar a sessão: o erro pode ser justamente dela.
    // eslint-disable-next-line no-restricted-globals
    void fetch(`${apiUrl}/v1/client-errors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'omit',
      // Sai mesmo se a página fechar logo depois do erro.
      keepalive: true,
    }).catch(() => undefined);
  }

  /** Nunca lança: já se está tratando um erro. */
  function report(error: unknown): void {
    try {
      send(error);
    } catch {
      // Sem laço: a falha em avisar não vira outro aviso.
    }
  }

  return {
    report,
    /** Erros fora das telas: `window.onerror` e promessas rejeitadas. Devolve como desligar. */
    listen(): () => void {
      const onError = (event: ErrorEvent) => {
        if (EXTENSION.test(event.filename)) return;
        report(event.error ?? new Error(event.message));
      };
      const onRejection = (event: PromiseRejectionEvent) => report(event.reason);
      window.addEventListener('error', onError);
      window.addEventListener('unhandledrejection', onRejection);
      return () => {
        window.removeEventListener('error', onError);
        window.removeEventListener('unhandledrejection', onRejection);
      };
    },
  };
}

/** Só no app publicado: em desenvolvimento e nos testes, o console basta. */
export const errorReporter = createErrorReporter({
  enabled: import.meta.env.PROD && !config.useMocks,
  apiUrl: config.apiUrl,
  release: import.meta.env.APP_VERSION,
});

/** Ponto único por onde passam os erros que chegaram a uma tela de erro (FE-104). */
export function reportError(error: unknown): void {
  console.error(error);
  errorReporter.report(error);
}
