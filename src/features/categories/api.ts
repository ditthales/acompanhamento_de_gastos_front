import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { keys } from '@/api/keys';
import { useSession } from '@/features/auth/session';
import { wsPath } from '@/features/workspace/api';
import type { Category } from './types';

/** Categorias ativas (BE-035), todas as `scope`: quem usa filtra (`CategoryPicker`), para uma entrada só no cache. */
export function useCategories() {
  const { workspaceId: ws } = useSession();
  return useQuery({
    queryKey: keys.categories(ws ?? ''),
    queryFn: ({ signal }) =>
      api.get<{ items: Category[] }>(`${wsPath(ws!)}/categories`, { signal }),
    enabled: ws !== null,
    select: (data) => data.items,
  });
}
