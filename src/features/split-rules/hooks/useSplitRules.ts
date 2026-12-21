import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import type { CreateSplitRuleBody, UpdateSplitRuleBody } from '../schemas';
import type {
  SplitPreview,
  SplitRule,
  SplitRuleDetail,
  SplitRuleList,
  UpdatedSplitRule,
} from '../types';

function useWs(): string {
  const { workspaceId } = useSession();
  return workspaceId ?? '';
}

const rulePath = (ws: string, id: string) => `${wsPath(ws)}/split-rules/${encodeURIComponent(id)}`;

/** Toda escrita invalida as regras (a tela, o seletor "como dividir" e os detalhes, pelo prefixo). */
const invalidateRules = (qc: QueryClient, ws: string) =>
  qc.invalidateQueries({ queryKey: keys.splitRules(ws) });

/**
 * Reaplicar (BE-043) regrava as partes dos lançamentos dos ciclos `open` e `planned`: mudam
 * resumos, checklists, listas de lançamentos e saldos das pessoas.
 */
const invalidateReapplied = (qc: QueryClient, ws: string) =>
  Promise.all([
    qc.invalidateQueries({ queryKey: keys.cycles(ws) }),
    qc.invalidateQueries({ queryKey: ['ws', ws, 'transactions'] }),
    qc.invalidateQueries({ queryKey: keys.people(ws) }),
  ]);

/** Regras do workspace, arquivadas inclusive (BE-040 com `include_archived=true`). */
export function useSplitRuleList() {
  const ws = useWs();
  return useQuery({
    queryKey: keys.splitRulesAll(ws),
    queryFn: ({ signal }) =>
      api.get<SplitRuleList>(`${wsPath(ws)}/split-rules`, {
        query: { include_archived: true },
        signal,
      }),
    enabled: ws !== '',
    select: (data) => data.items,
  });
}

/** Uma regra com o `usage` (BE-042), para avisar antes de editar. */
export function useSplitRule(id: string | null) {
  const ws = useWs();
  return useQuery({
    queryKey: keys.splitRule(ws, id ?? ''),
    queryFn: ({ signal }) => api.get<SplitRuleDetail>(rulePath(ws, id!), { signal }),
    enabled: ws !== '' && id !== null,
  });
}

/** Como o servidor divide `amountCents` pela regra salva (BE-045). */
export function useSplitPreview(id: string | null, amountCents: number, enabled = true) {
  const ws = useWs();
  return useQuery({
    queryKey: keys.splitPreview(ws, id ?? '', amountCents),
    queryFn: ({ signal }) =>
      api.get<SplitPreview>(`${rulePath(ws, id!)}/preview`, {
        query: { amount_cents: amountCents },
        signal,
      }),
    enabled: enabled && ws !== '' && id !== null,
  });
}

/** `POST {ws}/split-rules` (BE-041). */
export function useCreateSplitRule() {
  const qc = useQueryClient();
  const ws = useWs();
  return useMutation({
    mutationFn: (body: CreateSplitRuleBody) =>
      api.post<SplitRule>(`${wsPath(ws)}/split-rules`, body),
    onSuccess: () => invalidateRules(qc, ws),
  });
}

/** `PATCH {ws}/split-rules/{id}` (BE-043), também para restaurar (`{ archived: false }`). */
export function useUpdateSplitRule() {
  const qc = useQueryClient();
  const ws = useWs();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateSplitRuleBody }) =>
      api.patch<UpdatedSplitRule>(rulePath(ws, id), body),
    onSuccess: async (result, { body }) => {
      await Promise.all([
        invalidateRules(qc, ws),
        body.reapply_to_open_cycles || result.reapplied_transactions
          ? invalidateReapplied(qc, ws)
          : null,
      ]);
    },
  });
}

/** `DELETE {ws}/split-rules/{id}` (BE-044): arquiva. */
export function useArchiveSplitRule() {
  const qc = useQueryClient();
  const ws = useWs();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(rulePath(ws, id)),
    onSuccess: () => invalidateRules(qc, ws),
  });
}
