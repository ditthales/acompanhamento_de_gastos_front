import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import type { MeResponse } from '@/features/auth/types';

/**
 * `GET /v1/me` (BE-015): nome, e-mail e fuso do usuário logado. Enquanto o e-mail não está
 * confirmado, busca de novo toda vez que volta para a janela: a confirmação acontece em outra aba (FE-113).
 */
export function useMe({ enabled = true }: { enabled?: boolean } = {}) {
  const { status } = useSession();
  return useQuery({
    queryKey: keys.me,
    queryFn: ({ signal }) => api.get<MeResponse>('/v1/me', { signal }),
    enabled: enabled && status === 'authenticated',
    refetchOnWindowFocus: ({ state }) => (state.data?.email_verified_at === null ? 'always' : true),
  });
}
