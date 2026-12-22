import { monthsBetween } from '@/lib/dates';

export type Suggestion = { kind: 'past' } | { kind: 'monthly'; cents: number } | null;

/**
 * Quanto guardar por mês para chegar ao alvo até `targetDate`, enquanto o usuário digita: a mesma
 * conta do BE-124 (o que falta ÷ meses, para cima; no próprio mês, tudo). Depois de salvar, vale o
 * `suggested_contribution_cents` da API. `null`: sem data ou nada faltando.
 */
export function suggestContribution(
  baseMonth: string,
  targetDate: string,
  remainingCents: number,
): Suggestion {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) return null;
  const months = monthsBetween(baseMonth, targetDate);
  if (months < 0) return { kind: 'past' };
  if (remainingCents <= 0) return null;
  return { kind: 'monthly', cents: Math.ceil(remainingCents / Math.max(months, 1)) };
}
