import type { QueryClient } from '@tanstack/react-query';
import { keys } from '@/api/keys';

/**
 * O que muda quando um plano muda (FE-061, FE-062): os planos e o detalhe, a projeção e o saldo
 * por credor (`installments`), os ciclos (faturas, checklist, resumo), as listas de lançamentos e
 * as pessoas (saldos, quando há regra).
 */
export function invalidatePlans(qc: QueryClient, ws: string) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: ['ws', ws, 'installment-plans'] }),
    qc.invalidateQueries({ queryKey: ['ws', ws, 'installments'] }),
    qc.invalidateQueries({ queryKey: keys.cycles(ws) }),
    qc.invalidateQueries({ queryKey: ['ws', ws, 'transactions'] }),
    qc.invalidateQueries({ queryKey: keys.people(ws) }),
  ]);
}
