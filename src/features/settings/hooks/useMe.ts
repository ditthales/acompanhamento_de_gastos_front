import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import type { MeResponse } from '@/features/auth/types';

/** `GET /v1/me` (BE-015): nome, e-mail e fuso do usuário logado. */
export function useMe() {
  const { status } = useSession();
  return useQuery({
    queryKey: keys.me,
    queryFn: ({ signal }) => api.get<MeResponse>('/v1/me', { signal }),
    enabled: status === 'authenticated',
  });
}
