import type { PersonBalances } from '@/features/settlements/types';
import { agreementTotal, expectedCents } from '@/features/settlements/lib/agreement';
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
  'owed' | 'carriedIn' | 'forecast' | 'iOwe' | 'settled' | 'paidByMe' | 'carriedOut' | 'deferred';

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

/** O que decide quanto conta num ciclo do extrato. */
export type CycleAmounts = BalanceAmounts &
  Pick<
    StatementCycle,
    'status' | 'balance_cents' | 'agreed_cents' | 'deferred_cents' | 'pending_cents'
  >;

/**
 * Quanto conta num ciclo do extrato (FE-163, D-046): o combinado, com o que veio de antes e sem o que
 * ficou para o próximo. No fechado vale o saldo real: lá nada fica para depois, e descontar pelo combinado
 * antigo esconderia um resto que não foi transferido.
 */
export const cycleAmount = (c: Pick<CycleAmounts, 'status' | 'balance_cents' | 'pending_cents'>) =>
  c.status === 'closed' ? c.balance_cents : c.pending_cents;

/** As linhas do ciclo no extrato: as do saldo e o que ficou para o próximo. Somam `cycleAmount`. */
export function cycleLines(c: CycleAmounts): BalanceLine[] {
  const lines = balanceLines(c);
  return c.deferred_cents === 0
    ? lines
    : [...lines, { kind: 'deferred', cents: -c.deferred_cents }];
}

export interface CycleAgreement {
  agreed: number;
  /** Tudo o que ela pagaria no ciclo, contando o que já pagou e o que passou adiante ao fechar. */
  total: number;
  /** O que falta do combinado, só depois de ela pagar uma parte. */
  missing: number | null;
}

/** O combinado do ciclo, ou `null` sem ele ou sem dívida dela para combinar, como no painel. */
export function cycleAgreement(c: CycleAmounts): CycleAgreement | null {
  const owed = expectedCents(c) + c.carried_out_cents;
  if (c.agreed_cents === null || owed <= 0) return null;
  const partial = c.status !== 'closed' && c.received_cents > 0 && c.pending_cents > 0;
  return {
    agreed: c.agreed_cents,
    total: agreementTotal(c) + c.carried_out_cents,
    missing: partial ? c.pending_cents : null,
  };
}

/** Nomes dos ciclos ligados a um ciclo do extrato; ausente quando não dá para saber qual é. */
export interface LinkedCycles {
  carriedIn?: string;
  forecast?: string;
  carriedOut?: string;
  /** O ciclo que recebe o que passou do combinado. */
  deferred?: string;
  forecastId?: string;
  deferredId?: string;
}

type LinkableCycle = Pick<
  StatementCycle,
  | 'cycle_id'
  | 'label'
  | 'reference_month'
  | 'status'
  | 'carried_in_cents'
  | 'carried_out_cents'
  | 'forecast_in_cents'
  | 'deferred_cents'
>;

/**
 * De onde veio e para onde foi o saldo de um ciclo. A lista de ciclos traz só os valores, então o par
 * é o ciclo mais próximo de que saiu (ou em que entrou) o mesmo valor. Com várias origens somadas
 * nenhum bate, e o texto fica sem o nome: o detalhe do ciclo lista cada uma. O previsto vem sempre do
 * ciclo não fechado logo antes (BE-114), e o que passa do combinado vai para o logo depois, que está
 * sempre na lista porque recebe um previsto.
 */
export function linkedCycles(cycles: LinkableCycle[], cycleId: string): LinkedCycles {
  const cycle = cycles.find((c) => c.cycle_id === cycleId);
  if (!cycle) return {};
  const byMonth = [...cycles].sort((a, b) => a.reference_month.localeCompare(b.reference_month));
  const before = byMonth.filter((c) => c.reference_month < cycle.reference_month).reverse();
  const after = byMonth.filter((c) => c.reference_month > cycle.reference_month);
  const forecast = cycle.forecast_in_cents ? before.find((c) => c.status !== 'closed') : undefined;
  const deferred = cycle.deferred_cents ? after.find((c) => c.status !== 'closed') : undefined;
  return {
    carriedIn: cycle.carried_in_cents
      ? before.find((c) => c.carried_out_cents === cycle.carried_in_cents)?.label
      : undefined,
    forecast: forecast?.label,
    carriedOut: cycle.carried_out_cents
      ? after.find((c) => c.carried_in_cents === cycle.carried_out_cents)?.label
      : undefined,
    deferred: deferred?.label,
    forecastId: forecast?.cycle_id,
    deferredId: deferred?.cycle_id,
  };
}

/** Nome de uma linha: "Veio de nov-26", ou "Veio de ciclos anteriores" sem o ciclo. */
export function balanceLineLabel(kind: BalanceLineKind, name: string, linked: LinkedCycles) {
  if (kind === 'carriedIn' || kind === 'forecast' || kind === 'carriedOut' || kind === 'deferred') {
    const cycle = linked[kind];
    return cycle
      ? t(`people.balanceLines.${kind}`, { cycle })
      : t(`people.balanceLines.${kind}Unknown`);
  }
  return t(`people.balanceLines.${kind}`, { name });
}

/**
 * O nome no extrato (FE-163): o que veio de antes é saldo de meses anteriores, já transferido ou ainda
 * previsto. O painel, que mostra o ciclo por dentro, separa os dois.
 */
export function cycleLineLabel(kind: BalanceLineKind, name: string, linked: LinkedCycles) {
  if (kind !== 'carriedIn' && kind !== 'forecast') return balanceLineLabel(kind, name, linked);
  const cycle = linked[kind];
  return cycle
    ? t('people.balanceLines.previous', { cycle })
    : t('people.balanceLines.previousUnknown');
}

/** "R$ 1.500,00 de R$ 5.000,00". */
export const agreementText = ({ agreed, total }: CycleAgreement) =>
  t('people.agreement.of', { agreed: formatMoney(agreed), total: formatMoney(total) });
