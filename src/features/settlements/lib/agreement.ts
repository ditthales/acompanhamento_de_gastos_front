/** Os valores da pessoa no ciclo que decidem o efeito do combinado (BE-104). */
export interface AgreementAmounts {
  balance_cents: number;
  /** O que ela já pagou no ciclo. O que eu paguei a ela não desconta do combinado. */
  received_cents: number;
  /** Previsto do ciclo anterior ainda não fechado, que também conta neste. */
  forecast_in_cents: number;
}

export interface AgreementEffect {
  /** O que ainda conta neste ciclo. */
  counted: number;
  /** O que passa do combinado e fica previsto para o próximo ciclo. */
  deferred: number;
  /** O combinado passa do saldo: conta só o saldo. */
  exceeds: boolean;
}

/** O que se espera receber da pessoa no ciclo, sem combinado. */
export const expectedCents = (p: AgreementAmounts) => p.balance_cents + p.forecast_in_cents;

/** Tudo o que ela pagaria no ciclo, contando o que já pagou: a base do combinado. */
export const agreementTotal = (p: AgreementAmounts) => expectedCents(p) + p.received_cents;

/**
 * Efeito de um combinado (BE-114), com a mesma conta do servidor, para mostrar enquanto a pessoa
 * digita. O combinado é o total do ciclo: o que ela já pagou sai dele. Só o saldo do próprio ciclo
 * é empurrado para o seguinte, nunca o previsto que veio de antes.
 */
export function agreementEffect(person: AgreementAmounts, agreed: number): AgreementEffect {
  const expected = expectedCents(person);
  const remaining = Math.max(agreed - person.received_cents, 0);
  if (expected <= 0) return { counted: expected, deferred: 0, exceeds: false };
  return {
    counted: Math.min(expected, remaining),
    deferred: Math.max(person.balance_cents - remaining, 0),
    exceeds: remaining > expected,
  };
}
