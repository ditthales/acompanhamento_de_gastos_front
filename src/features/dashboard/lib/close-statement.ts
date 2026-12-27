import type { Statement, StatementClosePreview } from '@/features/cycles/types';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';

/** Valor cobrado menos lançamentos, numa fatura fechada (BE-197); 0 enquanto ela é uma projeção. */
export const statementDifference = (
  s: Pick<Statement, 'closed_on' | 'amount_cents' | 'projected_cents'>,
): number => (s.closed_on === null ? 0 : s.amount_cents - s.projected_cents);

/** A soma dos lançamentos da fatura depois de mover só as compras em `moving`. */
export function projectedAfter(
  { projected_cents, leaving, entering }: StatementClosePreview,
  moving: ReadonlySet<string>,
): number {
  const sum = (items: StatementClosePreview['leaving']) =>
    items.reduce((total, i) => total + (moving.has(i.id) ? i.amount_cents : 0), 0);
  return projected_cents - sum(leaving) + sum(entering);
}

/** "R$ 30,00 a mais que os lançamentos"; `null` se bate. */
export function differenceText(cents: number): string | null {
  if (cents === 0) return null;
  return t(cents > 0 ? 'statements.more' : 'statements.less', {
    value: formatMoney(Math.abs(cents)),
  });
}
