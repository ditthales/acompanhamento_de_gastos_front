import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import type { components } from '@/api/types';
import { useSession } from '@/features/auth/session';
import type { SplitRule } from '@/features/split-rules/types';
import { wsPath } from '@/features/workspace/api';
import type { CreatePersonBody, UpdatePersonBody } from '../schemas';
import type { Person } from '../types';

/** Resposta de `DELETE {ws}/people/{id}?dry_run=true` (BE-026). */
export type ArchivePersonPreview = components['schemas']['ArchivePersonPreview'];

function useWs(): string {
  const { workspaceId } = useSession();
  return workspaceId ?? '';
}

const personPath = (ws: string, id: string) => `${wsPath(ws)}/people/${encodeURIComponent(id)}`;

/**
 * Toda escrita invalida as pessoas (a tela, os seletores e os extratos, pelo prefixo), o `GET
 * {ws}` (que conta as pessoas, `people_count`) e as regras de divisão, que mostram o nome de
 * cada participante.
 */
const invalidatePeople = (qc: QueryClient, ws: string) =>
  Promise.all([
    qc.invalidateQueries({ queryKey: keys.people(ws) }),
    qc.invalidateQueries({ queryKey: keys.workspace(ws), exact: true }),
    qc.invalidateQueries({ queryKey: keys.splitRules(ws) }),
  ]);

/** Pessoas do workspace, arquivadas inclusive (BE-023 com `include_archived=true`). */
export function usePeopleList() {
  const ws = useWs();
  return useQuery({
    queryKey: keys.peopleAll(ws),
    queryFn: ({ signal }) =>
      api.get<{ items: Person[] }>(`${wsPath(ws)}/people`, {
        query: { include_archived: true },
        signal,
      }),
    enabled: ws !== '',
    select: (data) => data.items,
  });
}

/** `POST {ws}/people` (BE-024). */
export function useCreatePerson() {
  const qc = useQueryClient();
  const ws = useWs();
  return useMutation({
    mutationFn: (body: CreatePersonBody) => api.post<Person>(`${wsPath(ws)}/people`, body),
    onSuccess: () => invalidatePeople(qc, ws),
  });
}

/** `PATCH {ws}/people/{id}` (BE-025), também para restaurar (`{ archived: false }`). */
export function useUpdatePerson() {
  const qc = useQueryClient();
  const ws = useWs();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdatePersonBody }) =>
      api.patch<Person>(personPath(ws, id), body),
    onSuccess: () => invalidatePeople(qc, ws),
  });
}

/** `DELETE {ws}/people/{id}?dry_run=true` (BE-026): o que arquivar implica, sem arquivar. */
export function usePreviewArchivePerson() {
  const ws = useWs();
  return useMutation({
    mutationFn: (id: string) =>
      api.delete<ArchivePersonPreview>(personPath(ws, id), { query: { dry_run: true } }),
  });
}

/** `DELETE {ws}/people/{id}` (BE-026): arquiva. */
export function useArchivePerson() {
  const qc = useQueryClient();
  const ws = useWs();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(personPath(ws, id)),
    onSuccess: () => invalidatePeople(qc, ws),
  });
}

/**
 * Regras de divisão (BE-040), para dar nome às que impedem arquivar uma pessoa. Só buscadas
 * quando a recusa acontece.
 */
export function useSplitRuleNames(enabled: boolean) {
  const ws = useWs();
  return useQuery({
    queryKey: keys.splitRules(ws),
    queryFn: ({ signal }) =>
      api.get<{ items: SplitRule[] }>(`${wsPath(ws)}/split-rules`, { signal }),
    enabled: enabled && ws !== '',
    select: (data) => new Map(data.items.map((r) => [r.id, r.name])),
  });
}
