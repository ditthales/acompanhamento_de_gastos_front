import { describe, expect, it } from 'vitest';
import { agreementEffect, agreementTotal } from '../lib/agreement';

const person = (balance: number, settled = 0, forecast = 0) => ({
  balance_cents: balance,
  received_cents: settled,
  forecast_in_cents: forecast,
});

/** Os mesmos casos do BE-114. */
describe('agreementEffect (FE-083)', () => {
  it.each([
    ['menor que o saldo', person(230000), 140000, 140000, 90000, false],
    ['igual ao saldo', person(230000), 230000, 230000, 0, false],
    ['maior que o saldo', person(230000), 300000, 230000, 0, true],
    ['zero', person(230000), 0, 0, 230000, false],
    ['já pagou uma parte', person(190000, 40000), 140000, 100000, 90000, false],
    ['já pagou mais que o combinado', person(80000, 150000), 140000, 0, 80000, false],
    [
      'já pagou o combinado, só com previsto',
      person(-140000, 140000, 360000),
      140000,
      0,
      220000,
      false,
    ],
    ['saldo negativo não tem efeito', person(-3000), 10000, -3000, 0, false],
    [
      'o previsto que veio de antes também segue adiante',
      person(10000, 0, 90000),
      50000,
      50000,
      50000,
      false,
    ],
  ])('%s', (_, amounts, agreed, counted, deferred, exceeds) => {
    expect(agreementEffect(amounts, agreed)).toEqual({ counted, deferred, exceeds });
  });

  it('o total do ciclo soma o saldo, o previsto e o que já foi pago', () => {
    expect(agreementTotal(person(190000, 40000, 5000))).toBe(235000);
  });
});
