import type { PersonBalances } from '@/features/settlements/types';
import { t } from '@/i18n/pt-BR';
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

type StatementCycle = PersonBalances['cycles'][number];

/** Os valores que formam o saldo de uma pessoa num ciclo, iguais no painel e no extrato. */
export type BalanceAmounts = Pick<
  StatementCycle,
  | 'owed_cents'
  | 'i_owe_cents'
  | 'received_cents'
  | 'paid_cents'
  | 'carried_in_cents'
  | 'carried_out_cents'
  | 'forecast_in_cents'
>;

export type BalanceLineKind =
  'owed' | 'carriedIn' | 'forecast' | 'iOwe' | 'settled' | 'paidByMe' | 'carriedOut';

export interface BalanceLine {
  kind: BalanceLineKind;
  /** Com o sinal que tem na conta: negativo diminui o que ela me deve. */
  cents: number;
}

/**
 * As linhas que explicam o saldo (FE-084), só as diferentes de zero. Somam o saldo do ciclo mais o
 * previsto, que o servidor manda fora do saldo porque ainda pode mudar.
 */
export function balanceLines(b: BalanceAmounts): BalanceLine[] {
  const lines: BalanceLine[] = [
    { kind: 'owed', cents: b.owed_cents },
    { kind: 'carriedIn', cents: b.carried_in_cents },
    { kind: 'forecast', cents: b.forecast_in_cents },
    { kind: 'iOwe', cents: -b.i_owe_cents },
    { kind: 'settled', cents: -b.received_cents },
    { kind: 'paidByMe', cents: b.paid_cents },
    { kind: 'carriedOut', cents: -b.carried_out_cents },
  ];
  return lines.filter((line) => line.cents !== 0);
}

/** Nomes dos ciclos ligados a um ciclo do extrato; ausente quando não dá para saber qual é. */
export interface LinkedCycles {
  carriedIn?: string;
  forecast?: string;
  carriedOut?: string;
}

/**
 * De onde veio e para onde foi o saldo de um ciclo. A lista de ciclos traz só os valores, então o par
 * é o ciclo mais próximo de que saiu (ou em que entrou) o mesmo valor. Com várias origens somadas
 * nenhum bate, e o texto fica sem o nome: o detalhe do ciclo lista cada uma. O previsto vem sempre do
 * ciclo não fechado logo antes (BE-114).
 */
export function linkedCycles(cycles: StatementCycle[], cycleId: string): LinkedCycles {
  const cycle = cycles.find((c) => c.cycle_id === cycleId);
  if (!cycle) return {};
  const byMonth = [...cycles].sort((a, b) => a.reference_month.localeCompare(b.reference_month));
  const before = byMonth.filter((c) => c.reference_month < cycle.reference_month).reverse();
  const after = byMonth.filter((c) => c.reference_month > cycle.reference_month);
  return {
    carriedIn: cycle.carried_in_cents
      ? before.find((c) => c.carried_out_cents === cycle.carried_in_cents)?.label
      : undefined,
    forecast: cycle.forecast_in_cents
      ? before.find((c) => c.status !== 'closed')?.label
      : undefined,
    carriedOut: cycle.carried_out_cents
      ? after.find((c) => c.carried_in_cents === cycle.carried_out_cents)?.label
      : undefined,
  };
}

/** Nome de uma linha: "Veio de nov-26", ou "Veio de ciclos anteriores" sem o ciclo. */
export function balanceLineLabel(kind: BalanceLineKind, name: string, linked: LinkedCycles) {
  if (kind === 'carriedIn' || kind === 'forecast' || kind === 'carriedOut') {
    const cycle = linked[kind];
    return cycle
      ? t(`people.balanceLines.${kind}`, { cycle })
      : t(`people.balanceLines.${kind}Unknown`);
  }
  return t(`people.balanceLines.${kind}`, { name });
}
