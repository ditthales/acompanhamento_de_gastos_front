import { http } from 'msw';
import type { ApiErrorDetail } from '@/api/errors';
import { apiUrl, errorResponse, wsUrl } from './handlers/shared';
import { server } from './server';

export type MockMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

const METHODS = {
  GET: http.get,
  POST: http.post,
  PUT: http.put,
  PATCH: http.patch,
  DELETE: http.delete,
};

/**
 * Faz a próxima chamada à rota falhar com o erro da API, e só ela: as seguintes voltam aos
 * handlers normais. O caminho é relativo ao workspace (`'/transactions'`), ou completo quando
 * começa por `/v1` (`'/v1/auth/login'`). Aceita parâmetros do MSW (`'/cycles/:id/close'`).
 *
 * ```ts
 * errorOnce('POST', '/transactions', 409, 'CYCLE_CLOSED');
 * ```
 */
export function errorOnce(
  method: MockMethod,
  path: string,
  status: number,
  code: string,
  details?: ApiErrorDetail[],
): void {
  const url = path.startsWith('/v1') ? apiUrl(path) : wsUrl(path);
  server.use(METHODS[method](url, () => errorResponse(status, code, details), { once: true }));
}
