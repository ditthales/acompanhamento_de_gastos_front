import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import type { Registration } from '../types';

/**
 * `GET /v1/auth/registration` (BE-145): quem pode criar conta. Sem repetir: se a leitura falhar, as
 * telas seguem como no modo `open`, e o servidor decide no cadastro.
 */
export function useRegistrationMode() {
  return useQuery({
    queryKey: keys.registration,
    queryFn: ({ signal }) => api.get<Registration>('/v1/auth/registration', { signal }),
    select: ({ mode }) => mode,
    retry: false,
  });
}
