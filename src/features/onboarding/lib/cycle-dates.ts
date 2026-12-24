import type { Account } from '@/features/accounts/types';
import type { RecurringTemplate } from '@/features/recurring/types';
import { addDays, addMonths, dayInCycle, onDay } from '@/lib/dates';

/**
 * O ciclo do salário: começa no dia em que ele cai, no mês de referência, e vai até a véspera do
 * seguinte (dia 28, dezembro → 28/12 a 27/01). Dia 31 vira o último dia dos meses curtos; dia 1 é o
 * mês cheio. `referenceMonth` é `YYYY-MM-01`.
 */
export const fromPayday = (referenceMonth: string, payday: number) => ({
  start_date: onDay(referenceMonth, payday),
  end_date: addDays(onDay(addMonths(referenceMonth, 1), payday), -1),
});

/** O dia da maior receita recorrente com dia certo, em geral o salário; sem nenhuma, dia 1. */
export function suggestedPayday(templates: RecurringTemplate[]): number {
  const best = templates
    .filter((r) => r.type === 'income' && r.archived_at === null && r.day_of_month !== null)
    .sort((a, b) => b.amount_cents - a.amount_cents)[0];
  return best?.day_of_month ?? 1;
}

export interface UpcomingDue {
  id: string;
  name: string;
  date: string;
}

/**
 * O que já foi cadastrado e vence no período, em ordem: faturas, empréstimos e despesas recorrentes
 * com dia. As do cartão ficam de fora, porque vencem com a fatura.
 */
export function upcomingDues(
  cycle: { start_date: string; end_date: string },
  referenceMonth: string,
  accounts: Account[],
  templates: RecurringTemplate[],
): UpcomingDue[] {
  const cards = new Set(accounts.filter((a) => a.kind === 'credit_card').map((a) => a.id));
  const fromAccounts = accounts
    .filter(
      (a) => a.archived_at === null && (a.kind === 'credit_card' || a.kind === 'loan') && a.due_day,
    )
    .map((a) => ({ id: a.id, name: a.name, day: a.due_day! }));
  const fromTemplates = templates
    .filter(
      (r) =>
        r.type === 'expense' &&
        r.archived_at === null &&
        r.day_of_month !== null &&
        !(r.account_id && cards.has(r.account_id)) &&
        r.starts_on_month <= referenceMonth &&
        (r.ends_on_month === null || referenceMonth <= r.ends_on_month),
    )
    .map((r) => ({ id: r.id, name: r.description, day: r.day_of_month! }));
  return [...fromAccounts, ...fromTemplates]
    .map(({ id, name, day }) => ({ id, name, date: dayInCycle(cycle, day) }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name, 'pt-BR'));
}
