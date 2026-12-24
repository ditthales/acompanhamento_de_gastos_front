import type { Transaction } from '../types';

/**
 * Receita ou despesa com uma pessoa, quitada porque a conta dela no ciclo está zerada (BE-168), sem
 * ter sido marcada. Não se desmarca no lançamento: o que se exclui é o acerto, no extrato da pessoa.
 */
export const settledWithPerson = (tx: Transaction) =>
  tx.is_settled && tx.settled_at === null && tx.counterparty_person_id !== null;
