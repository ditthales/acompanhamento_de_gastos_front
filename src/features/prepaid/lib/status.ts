import { t } from '@/i18n/pt-BR';
import { formatDate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import type { PrepaidCard } from '../types';

export interface PrepaidStatus {
  /** `attention`: a pessoa tem algo a fazer. */
  tone: 'attention' | 'neutral';
  text: string;
}

/** `2027-01-01` → `01/01`. */
export const dayMonth = (iso: string) => formatDate(iso).slice(0, 5);

/**
 * A linha abaixo do saldo (FE-165): só uma, a primeira que valer. As datas e o valor por dia vêm prontos
 * da API. `null`: não há o que dizer (cartão arquivado sem conferência, por exemplo).
 */
export function prepaidStatus(
  card: Pick<
    PrepaidCard,
    | 'balance_cents'
    | 'topup_cents'
    | 'overdue_topup_on'
    | 'next_topup_on'
    | 'per_day_cents'
    | 'last_checked_on'
  >,
): PrepaidStatus | null {
  if (card.overdue_topup_on && card.topup_cents !== null) {
    return {
      tone: 'attention',
      text: t('prepaid.status.overdue', {
        amount: formatMoney(card.topup_cents),
        date: dayMonth(card.overdue_topup_on),
      }),
    };
  }
  if (card.balance_cents < 0) return { tone: 'attention', text: t('prepaid.status.negative') };
  if (card.next_topup_on) {
    const date = dayMonth(card.next_topup_on);
    return {
      tone: 'neutral',
      text:
        card.per_day_cents === null
          ? t('prepaid.status.next', { date })
          : t('prepaid.status.perDay', { amount: formatMoney(card.per_day_cents), date }),
    };
  }
  if (!card.last_checked_on) return null;
  return {
    tone: 'neutral',
    text: t('prepaid.status.checked', { date: dayMonth(card.last_checked_on) }),
  };
}

/**
 * A mesma linha para quem só vê o cartão em "O que devo" (FE-167): sem o valor da recarga, que é do dono, e
 * sem pedir que confira, porque ela não tem como.
 */
export function sharedPrepaidStatus(
  card: Pick<PrepaidCard, 'balance_cents' | 'overdue_topup_on' | 'next_topup_on' | 'per_day_cents'>,
): string | null {
  if (card.overdue_topup_on) {
    return t('prepaid.status.overdueShared', { date: dayMonth(card.overdue_topup_on) });
  }
  if (card.balance_cents < 0) return t('prepaid.status.negativeShared');
  return prepaidStatus({ ...card, topup_cents: null, last_checked_on: null })?.text ?? null;
}
