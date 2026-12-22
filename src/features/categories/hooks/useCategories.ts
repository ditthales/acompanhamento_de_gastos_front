import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import type { CreateCategoryBody, UpdateCategoryBody } from '../schemas';
import type { Category, CategoryList } from '../types';

function useWs(): string {
  const { workspaceId } = useSession();
  return workspaceId ?? '';
}

/**
 * Toda escrita invalida as categorias (a tela e os seletores, pelo prefixo), os orçamentos
 * (arquivar apaga o limite padrão, FE-090) e, em todos os ciclos, os gráficos por categoria e os
 * orçamentos (`queryKey[4]`), que mostram nome, código e cor.
 */
export const invalidateCategories = (qc: QueryClient, ws: string) =>
  Promise.all([
    qc.invalidateQueries({ queryKey: keys.categories(ws) }),
    qc.invalidateQueries({ queryKey: keys.budgetsAll(ws) }),
    qc.invalidateQueries({
      predicate: (q) =>
        q.queryKey[0] === 'ws' &&
        q.queryKey[1] === ws &&
        (q.queryKey[4] === 'category-totals' || q.queryKey[4] === 'budgets'),
    }),
  ]);

/** Categorias do workspace, arquivadas inclusive (BE-035 com `include_archived=true`). */
export function useCategoryList() {
  const ws = useWs();
  return useQuery({
    queryKey: keys.categoriesAll(ws),
    queryFn: ({ signal }) =>
      api.get<CategoryList>(`${wsPath(ws)}/categories`, {
        query: { include_archived: true },
        signal,
      }),
    enabled: ws !== '',
    select: (data) => data.items,
  });
}

/** `POST {ws}/categories` (BE-036). */
export function useCreateCategory() {
  const qc = useQueryClient();
  const ws = useWs();
  return useMutation({
    mutationFn: (body: CreateCategoryBody) => api.post<Category>(`${wsPath(ws)}/categories`, body),
    onSuccess: () => invalidateCategories(qc, ws),
  });
}

/** `PATCH {ws}/categories/{id}` (BE-037), também para restaurar (`{ archived: false }`). */
export function useUpdateCategory() {
  const qc = useQueryClient();
  const ws = useWs();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateCategoryBody }) =>
      api.patch<Category>(`${wsPath(ws)}/categories/${encodeURIComponent(id)}`, body),
    onSuccess: () => invalidateCategories(qc, ws),
  });
}

/** `DELETE {ws}/categories/{id}` (BE-038): arquiva, e a categoria-pai leva as filhas junto. */
export function useArchiveCategory() {
  const qc = useQueryClient();
  const ws = useWs();
  return useMutation({
    mutationFn: (id: string) =>
      api.delete<void>(`${wsPath(ws)}/categories/${encodeURIComponent(id)}`),
    onSuccess: () => invalidateCategories(qc, ws),
  });
}
