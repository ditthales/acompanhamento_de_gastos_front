import { QueryClient } from '@tanstack/react-query';
import { isApiError } from './errors';

const MAX_RETRIES = 2;

/** Erro 4xx não melhora repetindo (validação, permissão, não encontrado, limite). */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  // Sem internet, repetir só atrasa o aviso ou os dados guardados (FE-156).
  if (!navigator.onLine) return false;
  if (isApiError(error) && error.status >= 400 && error.status < 500) return false;
  return failureCount < MAX_RETRIES;
}

/**
 * Voltar para o app busca de novo o que tem mais de 30 segundos (FE-152). Os números antigos ficam na
 * tela até os novos chegarem, e também se a busca falhar: use `isLoadingError` para trocar a tela por um
 * erro, e não `isError`.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      // `always`: por padrão, sem internet a consulta e a escrita ficariam paradas, sem erro na tela.
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: true,
        refetchOnReconnect: true,
        networkMode: 'always',
        retry: shouldRetry,
      },
      mutations: { retry: false, networkMode: 'always' },
    },
  });
}
