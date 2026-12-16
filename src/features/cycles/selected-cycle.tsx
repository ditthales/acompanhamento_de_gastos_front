import { createContext, useContext, type ReactNode } from 'react';
import { useCan } from '@/features/auth/guards';
import type { CycleDetail } from './types';

export interface SelectedCycle {
  /** Ciclo do cabeçalho: o da URL, senão o último aberto nesta sessão, senão o atual. */
  cycleId: string | null;
  /** Detalhe do ciclo selecionado (BE-053), quando já carregou. */
  cycle: CycleDetail | undefined;
  /** Ciclo fechado: somente leitura (nenhum botão de escrita ativo). */
  readOnly: boolean;
}

const SelectedCycleContext = createContext<SelectedCycle>({
  cycleId: null,
  cycle: undefined,
  readOnly: false,
});

export function SelectedCycleProvider({
  value,
  children,
}: {
  value: SelectedCycle;
  children: ReactNode;
}) {
  return <SelectedCycleContext.Provider value={value}>{children}</SelectedCycleContext.Provider>;
}

/** Ciclo selecionado no cabeçalho (FE-004). */
export function useSelectedCycle(): SelectedCycle {
  return useContext(SelectedCycleContext);
}

/**
 * `true` quando dá para escrever no ciclo selecionado: papel pelo menos `editor` e ciclo não
 * fechado. Botões de escrita das telas do ciclo usam isto em `disabled`.
 */
export function useCanWriteCycle(): boolean {
  const canEdit = useCan('editor');
  const { cycle, readOnly } = useSelectedCycle();
  return canEdit && cycle !== undefined && !readOnly;
}
