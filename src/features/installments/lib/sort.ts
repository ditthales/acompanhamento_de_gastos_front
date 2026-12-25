import type { DataTableSort } from '@/components/DataTable';
import type { InstallmentPlan } from '../types';
import { planPlace } from './place';
import { amountOf } from './plan-math';

const RESPONSIBILITY_ORDER = { mine: 0, shared: 1, others: 2 } as const;

/** Valor de cada coluna ordenável da tabela de Prestações (FE-060). */
const SORT_VALUES: Record<string, (plan: InstallmentPlan) => number | string> = {
  description: (p) => p.description.toLocaleLowerCase('pt-BR'),
  account: (p) => planPlace(p).toLocaleLowerCase('pt-BR'),
  person: (p) => (p.counterparty_person_name ?? '').toLocaleLowerCase('pt-BR'),
  current: (p) => p.status.current_number ?? -1,
  amount: (p) => amountOf(p, p.status.current_number),
  mine: (p) => p.status.my_installment_cents,
  remaining: (p) => p.status.remaining,
  outstanding: (p) => p.status.outstanding_cents,
  endsOn: (p) => p.last_reference_month,
  responsibility: (p) => RESPONSIBILITY_ORDER[p.status.responsibility],
};

export const SORTABLE_COLUMNS = Object.keys(SORT_VALUES);

/**
 * Ordena uma cópia dos planos. Sem ordenação escolhida, fica a do servidor (quem termina primeiro,
 * BE-080). Empates mantêm a ordem do servidor.
 */
export function sortPlans(plans: InstallmentPlan[], sort: DataTableSort | null): InstallmentPlan[] {
  const value = sort ? SORT_VALUES[sort.key] : undefined;
  if (!sort || !value) return plans;
  const factor = sort.direction === 'asc' ? 1 : -1;
  return plans
    .map((plan, index) => ({ plan, index }))
    .sort((a, b) => {
      const x = value(a.plan);
      const y = value(b.plan);
      const cmp =
        typeof x === 'number' && typeof y === 'number'
          ? x - y
          : String(x).localeCompare(String(y), 'pt-BR');
      return cmp * factor || a.index - b.index;
    })
    .map(({ plan }) => plan);
}

/** Clique no cabeçalho: nova coluna começa crescente; a mesma alterna; a terceira vez volta ao padrão. */
export function nextSort(current: DataTableSort | null, key: string): DataTableSort | null {
  if (current?.key !== key) return { key, direction: 'asc' };
  return current.direction === 'asc' ? { key, direction: 'desc' } : null;
}

/** Última parcela no mês de referência: em andamento e nada depois desta. */
export const isLastInstallment = (plan: InstallmentPlan) =>
  plan.status.state === 'active' && plan.status.remaining === 0;
