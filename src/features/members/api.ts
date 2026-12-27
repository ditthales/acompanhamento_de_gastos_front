import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import type { Role } from '@/features/auth/types';
import { wsPath } from '@/features/workspace/api';
import type { InviteBody } from './schemas';
import type {
  AcceptedInvitation,
  Invitation,
  InvitationList,
  InvitationPreview,
  Member,
  MemberList,
} from './types';

/** `GET {ws}/members` (BE-181): os membros e quem só vê o que deve. */
export function useMembers() {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: keys.members(ws ?? ''),
    queryFn: ({ signal }) => api.get<MemberList>(`${wsPath(ws!)}/members`, { signal }),
    enabled: ws !== null,
  });
}

/** `GET {ws}/invitations` (BE-182), só para o dono. */
export function useInvitations({ enabled }: { enabled: boolean }) {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: keys.invitations(ws ?? ''),
    queryFn: ({ signal }) => api.get<InvitationList>(`${wsPath(ws!)}/invitations`, { signal }),
    enabled: enabled && ws !== null,
    select: (data) => data.items,
  });
}

/** Quem tem acesso e os convites mudam juntos: perder a posse cancela os que a pessoa mandou. */
function useInvalidateMembers() {
  const queryClient = useQueryClient();
  const ws = useSession().workspaceId ?? '';
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: keys.members(ws) }),
      queryClient.invalidateQueries({ queryKey: keys.invitations(ws) }),
    ]);
}

/** `PATCH {ws}/members/{userId}` (BE-181). O próprio papel muda na sessão antes de a lista voltar. */
export function useChangeRole() {
  const session = useSession();
  const ws = session.workspaceId;
  const invalidate = useInvalidateMembers();
  return useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: Role }) => {
      const member = await api.patch<Member>(
        `${wsPath(ws!)}/members/${encodeURIComponent(userId)}`,
        { role },
      );
      if (userId === session.user?.id) await session.reloadWorkspaces();
      return member;
    },
    onSettled: invalidate,
  });
}

const memberPath = (ws: string, userId: string) =>
  `${wsPath(ws)}/members/${encodeURIComponent(userId)}`;

/** `DELETE {ws}/members/{userId}` (BE-181), de um membro ou de quem só vê o que deve. */
export function useRemoveMember() {
  const { workspaceId: ws } = useSession();
  const invalidate = useInvalidateMembers();
  return useMutation({
    mutationFn: (userId: string) => api.delete<void>(memberPath(ws!, userId)),
    onSettled: invalidate,
  });
}

/**
 * Sair do espaço (BE-181). Não invalida nada dele: a pessoa já não pode ler, e a tela vai para o
 * `fallback`.
 */
export function useLeaveWorkspace() {
  const { workspaceId: ws, user, reloadWorkspaces } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      await api.delete<void>(memberPath(ws!, user!.id));
      const { fallback } = await reloadWorkspaces();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: keys.workspaces }),
        queryClient.invalidateQueries({ queryKey: keys.me }),
      ]);
      return fallback;
    },
    // `LAST_OWNER`: o outro dono saiu antes, e a lista na tela está velha.
    onError: () => queryClient.invalidateQueries({ queryKey: keys.members(ws ?? '') }),
  });
}

/** `POST {ws}/invitations` (BE-182). Para o mesmo e-mail, cancela o convite anterior: é o reenviar. */
export function useInvite() {
  const { workspaceId: ws } = useSession();
  const invalidate = useInvalidateMembers();
  return useMutation({
    mutationFn: (body: InviteBody) => api.post<Invitation>(`${wsPath(ws!)}/invitations`, body),
    onSettled: invalidate,
  });
}

/** `DELETE {ws}/invitations/{id}` (BE-182). */
export function useCancelInvitation() {
  const { workspaceId: ws } = useSession();
  const invalidate = useInvalidateMembers();
  return useMutation({
    mutationFn: (id: string) =>
      api.delete<void>(`${wsPath(ws!)}/invitations/${encodeURIComponent(id)}`),
    onSettled: invalidate,
  });
}

/** `GET /v1/invitations/{token}` (BE-182): quem convidou e o que a pessoa vai ver. Não pede login. */
export function useInvitationPreview(token: string) {
  return useQuery({
    queryKey: keys.invitation(token),
    queryFn: ({ signal }) =>
      api.get<InvitationPreview>(`/v1/invitations/${encodeURIComponent(token)}`, { signal }),
  });
}

/**
 * `POST /v1/invitations/{token}` (BE-182). Aceitar de novo dá no mesmo. O link chegou pelo e-mail da
 * pessoa, então ele fica confirmado, e o aviso no topo do app some.
 */
export function useAcceptInvitation(token: string) {
  const { reloadWorkspaces } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const accepted = await api.post<AcceptedInvitation>(
        `/v1/invitations/${encodeURIComponent(token)}`,
      );
      // O espaço novo precisa estar na sessão antes de a tela ir para ele.
      await reloadWorkspaces();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: keys.me }),
        queryClient.invalidateQueries({ queryKey: keys.workspaces }),
        queryClient.invalidateQueries({ queryKey: keys.debts }),
      ]);
      return accepted;
    },
  });
}
