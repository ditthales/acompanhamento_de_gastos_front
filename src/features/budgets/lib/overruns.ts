import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import type { CycleBudget } from '../types';

/** Os orçamentos que não tinham passado do limite antes e agora passaram. */
export function overruns(before: CycleBudget[], after: CycleBudget[]): CycleBudget[] {
  const status = new Map(before.map((b) => [b.category_id, b.status]));
  return after.filter(
    (b) => b.status === 'over' && status.has(b.category_id) && status.get(b.category_id) !== 'over',
  );
}

/** "Pizza lançado. Comer fora passou do limite em R$ 40,00." */
export function withOverruns(message: string, items: CycleBudget[]): string {
  if (items.length === 0) return message;
  const warnings = items.map((b) => {
    const value = formatMoney(-b.remaining_cents);
    return b.category_id === null
      ? t('dashboard.budgets.overGeneralToast', { value })
      : t('dashboard.budgets.overToast', { name: b.name, value });
  });
  return `${message}. ${warnings.join(' ')}`;
}
