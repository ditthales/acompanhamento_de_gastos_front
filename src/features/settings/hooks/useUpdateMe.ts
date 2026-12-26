import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import type { UpdateMeBody } from '@/features/auth/schemas';
import { useSession } from '@/features/auth/session';
import type { SessionUser } from '@/features/auth/types';

/**
 * `PATCH /v1/me` (BE-016). No sucesso troca o usuário da sessão (cabeçalho e menu) e invalida
 * `keys.me` e as pessoas de todos os workspaces: o nome da pessoa "eu" acompanha o do usuário
 * nos workspaces em que ele é `owner`.
 */
export function useUpdateMe() {
  const queryClient = useQueryClient();
  const session = useSession();
  return useMutation({
    mutationFn: (body: UpdateMeBody) => api.patch<SessionUser>('/v1/me', body),
    onSuccess: async (user, body) => {
      const { id, email, display_name, locale, timezone, email_verified_at, is_demo } = user;
      session.updateUser({ id, email, display_name, locale, timezone, email_verified_at, is_demo });
      const invalidations = [queryClient.invalidateQueries({ queryKey: keys.me })];
      if (body.display_name !== undefined) {
        invalidations.push(
          queryClient.invalidateQueries({
            predicate: ({ queryKey }) => queryKey[0] === 'ws' && queryKey[2] === 'people',
          }),
        );
      }
      await Promise.all(invalidations);
    },
  });
}
