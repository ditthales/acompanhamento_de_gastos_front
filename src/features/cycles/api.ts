import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import { useIsDemo } from '@/features/demo/use-is-demo';
import { wsPath } from '@/features/workspace/api';
import { addMonths } from '@/lib/dates';
import type {
  ClosedCycle,
  CreateCycleBody,
  CreatedCycle,
  Cycle,
  CycleDeletionPreview,
  CycleDetail,
  CycleList,
  CycleSummary,
  UpdateCycleBody,
  UpdatedCycle,
} from './types';

/** Quantos ciclos o seletor do cabeçalho mostra; as setas alcançam os demais (FE-030). */
export const RECENT_CYCLES_LIMIT = 24;

const cyclesPath = (ws: string) => `${wsPath(ws)}/cycles`;
const cyclePath = (ws: string, id: string) => `${cyclesPath(ws)}/${encodeURIComponent(id)}`;

/** Os 24 ciclos mais recentes, mais novo primeiro (BE-050). */
export function useRecentCycles() {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: keys.cycles(ws ?? ''),
    queryFn: ({ signal }) =>
      api.get<CycleList>(cyclesPath(ws!), { query: { limit: RECENT_CYCLES_LIMIT }, signal }),
    enabled: ws !== null,
    select: (data) => data.items,
  });
}

/** O máximo que o BE-050 devolve de uma vez: dez anos de ciclos. */
const ALL_CYCLES_LIMIT = 120;

/** Os ciclos de uma vez, mais novo primeiro, para dar nome aos de uma busca no histórico (FE-120). */
export function useAllCycles() {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: [...keys.cycles(ws ?? ''), 'all'] as const,
    queryFn: ({ signal }) =>
      api.get<CycleList>(cyclesPath(ws!), { query: { limit: ALL_CYCLES_LIMIT }, signal }),
    enabled: ws !== null,
    select: (data) => data.items,
  });
}

/**
 * Um ciclo com `previous_id`/`next_id` (BE-053). `id` nulo não consulta. Na demonstração, busca de novo
 * ao voltar para a janela: de um dia para o outro, o ciclo pode ter sido refeito (FE-148).
 */
export function useCycle(id: string | null | undefined) {
  const { workspaceId: ws } = useSession();
  const isDemo = useIsDemo();
  return useQuery({
    refetchOnWindowFocus: isDemo,
    queryKey: keys.cycle(ws ?? '', id ?? ''),
    queryFn: ({ signal }) => api.get<CycleDetail>(cyclePath(ws!, id!), { signal }),
    enabled: ws !== null && !!id,
  });
}

/**
 * Todos os ciclos, em páginas de 24, para a lista (FE-030). O BE-050 não tem cursor: a página
 * seguinte pede `to` = mês anterior ao último recebido. Página com menos de 24 é a última.
 */
export function useCycleList() {
  const { workspaceId: ws } = useSession();
  return useInfiniteQuery({
    queryKey: [...keys.cycles(ws ?? ''), 'list'] as const,
    queryFn: ({ pageParam, signal }) =>
      api.get<CycleList>(cyclesPath(ws!), {
        query: { limit: RECENT_CYCLES_LIMIT, ...(pageParam ? { to: pageParam } : {}) },
        signal,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => {
      const oldest = last.items.at(-1);
      if (last.items.length < RECENT_CYCLES_LIMIT || !oldest) return undefined;
      return addMonths(oldest.reference_month, -1);
    },
    enabled: ws !== null,
    select: (data) => data.pages.flatMap((page) => page.items),
  });
}

/** Resumo do ciclo (BE-058). `enabled: false` adia a consulta (linha fora da tela, FE-030). */
export function useCycleSummary(id: string, { enabled = true }: { enabled?: boolean } = {}) {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: keys.summary(ws ?? '', id),
    queryFn: ({ signal }) => api.get<CycleSummary>(`${cyclePath(ws!, id)}/summary`, { signal }),
    enabled: ws !== null && enabled,
  });
}

/**
 * Editar rótulo, notas e datas (BE-054). Invalida os ciclos (lista, seletor e o próprio ciclo,
 * com resumo e checklist) e as listas de lançamentos, cujo período pode ter mudado.
 */
export function useUpdateCycle() {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateCycleBody }) =>
      api.patch<UpdatedCycle>(cyclePath(ws!, id), body),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.cycles(ws!) }),
        qc.invalidateQueries({ queryKey: ['ws', ws!, 'transactions'] }),
        qc.invalidateQueries({ queryKey: keys.people(ws!) }),
      ]),
  });
}

/**
 * Novo ciclo (BE-052). Invalida os ciclos (lista, seletor e, com `close_current`, o que foi
 * fechado, que fica abaixo de `keys.cycles`), o workspace (`open_cycle_id`, `cycles_count`) e as
 * pessoas: o ciclo novo recebe o saldo dos fechados anteriores (BE-113).
 */
export function useCreateCycle() {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateCycleBody) => api.post<CreatedCycle>(cyclesPath(ws!), body),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.cycles(ws!) }),
        qc.invalidateQueries({ queryKey: keys.workspace(ws!), exact: true }),
        qc.invalidateQueries({ queryKey: keys.people(ws!) }),
        qc.invalidateQueries({ queryKey: keys.budgetsAll(ws!) }),
      ]),
  });
}

/**
 * Depois de mudar o status de um ciclo: a lista, o seletor e os detalhes (`keys.cycles` é prefixo
 * de `keys.cycle`, então pega também o ciclo fechado junto ao tornar outro atual e o que recebe os
 * saldos, FE-082) e o workspace (`open_cycle_id`). As pessoas entram pelo extrato (FE-070), que
 * mostra o status e o saldo de cada ciclo, e os orçamentos porque fechar guarda no ciclo os limites
 * que valiam (BE-121).
 */
function invalidateCycleStatus(qc: QueryClient, ws: string) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: keys.cycles(ws) }),
    qc.invalidateQueries({ queryKey: keys.workspace(ws), exact: true }),
    qc.invalidateQueries({ queryKey: keys.people(ws) }),
    qc.invalidateQueries({ queryKey: keys.budgetsAll(ws) }),
  ]);
}

/** Tornar atual (BE-055): `planned` → `open`, fechando o atual na mesma transação. */
export function useOpenCycle() {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api.post<Cycle>(`${cyclePath(ws!, id)}/open`, { close_current: true }),
    onSuccess: () => invalidateCycleStatus(qc, ws!),
  });
}

/**
 * Fechar (BE-056). `dryRun` só confere: devolve o que passa e os pendentes sem fechar e não invalida nada.
 */
export function useCloseCycle() {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, dryRun = false }: { id: string; dryRun?: boolean }) =>
      api.post<ClosedCycle>(`${cyclePath(ws!, id)}/close`, undefined, {
        query: dryRun ? { dry_run: true } : undefined,
      }),
    onSuccess: (_data, { dryRun }) => (dryRun ? undefined : invalidateCycleStatus(qc, ws!)),
  });
}

/** Reabrir ciclo fechado (BE-057): `closed` → `planned`. */
export function useReopenCycle() {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<Cycle>(`${cyclePath(ws!, id)}/reopen`),
    onSuccess: () => invalidateCycleStatus(qc, ws!),
  });
}

/**
 * O que não volta se o ciclo for excluído (BE-179). `gcTime: 0`: ao abrir o diálogo de novo, confere
 * de novo, porque um lançamento feito em qualquer tela muda a resposta.
 */
export function useCycleDeletionPreview(id: string) {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: keys.deletionPreview(ws ?? '', id),
    queryFn: ({ signal }) =>
      api.get<CycleDeletionPreview>(`${cyclePath(ws!, id)}/deletion-preview`, { signal }),
    enabled: ws !== null,
    gcTime: 0,
  });
}

/**
 * Excluir ciclo planejado (BE-179), com tudo o que está nele. Muda lançamentos, prestações, pessoas,
 * reservas, orçamentos e os outros ciclos, então invalida o espaço inteiro. Do excluído, só o
 * detalhe é buscado de novo: o 404 dele faz o cabeçalho voltar ao ciclo atual (`Layout`).
 */
export function useDeleteCycle() {
  const { workspaceId: ws } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(cyclePath(ws!, id)),
    onSuccess: (_data, id) =>
      qc.invalidateQueries({
        queryKey: keys.workspace(ws!),
        predicate: ({ queryKey }) =>
          !(queryKey[2] === 'cycles' && queryKey[3] === id && queryKey.length > 4),
      }),
  });
}
