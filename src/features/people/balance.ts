import { formatMoney } from '@/lib/money';

/**
 * Como ler o saldo total de uma pessoa (`balance_cents`, BE-023): positivo, ela me deve;
 * negativo, eu devo a ela; zero, em dia.
 */
export type BalanceDirection = 'owes_me' | 'i_owe' | 'settled';

export function balanceDirection(cents: number): BalanceDirection {
  if (cents > 0) return 'owes_me';
  if (cents < 0) return 'i_owe';
  return 'settled';
}

/** Valor sem sinal, já que a frase diz quem deve a quem. */
export const absMoney = (cents: number) => formatMoney(Math.abs(cents));
