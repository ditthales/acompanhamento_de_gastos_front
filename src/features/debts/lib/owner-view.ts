import type { DebtCycle } from '../types';

/**
 * O ciclo com os nomes do extrato da dona (FE-164), para usar as mesmas contas dele: o que eu paguei é o
 * que ela recebeu, e a parte dela no que eu comprei é o que ela deve. O sinal já é o mesmo: positivo, eu devo.
 */
export const ownerView = (cycle: DebtCycle) => ({
  ...cycle,
  i_owe_cents: cycle.owed_to_me_cents,
  received_cents: cycle.paid_cents,
  paid_cents: cycle.received_cents,
});
