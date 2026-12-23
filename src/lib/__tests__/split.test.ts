import { describe, expect, it } from 'vitest';
import {
  percentSum,
  ratiosOf,
  splitAmount,
  weightsFromRule,
  type SplitInput,
  type SplitMethodName,
} from '../split';
// Cópia de `test/fixtures/split-cases.json` do backend (BE-131): mudou lá, copie de novo.
import splitCases from './split-cases.json';

const me = (extra: Partial<SplitInput> = {}): SplitInput => ({
  person_id: 'eu',
  is_self: true,
  ...extra,
});
const other = (id: string, extra: Partial<SplitInput> = {}): SplitInput => ({
  person_id: id,
  is_self: false,
  ...extra,
});

const couple = weightsFromRule('percent', [me({ percent: 60 }), other('P', { percent: 40 })]);
const shareOf = (r: ReturnType<typeof splitAmount>, id: string) =>
  r.shares.find((s) => s.person_id === id)?.amount_cents;

describe('splitAmount (mesma tabela de BE-045)', () => {
  it.each([
    [10000, 4000, 6000],
    [10001, 4000, 6001],
    [10005, 4002, 6003],
    [-5000, -2000, -3000],
  ])('%i com eu 0,6 / P 0,4 → P %i, eu %i', (amount, partner, mine) => {
    const r = splitAmount(amount, couple);
    expect(shareOf(r, 'P')).toBe(partner);
    expect(r.my_amount_cents).toBe(mine);
    expect(shareOf(r, 'eu')).toBe(mine);
  });

  it('100 em 3 iguais: 33, 33 e eu 34', () => {
    const r = splitAmount(100, weightsFromRule('equal', [me(), other('A'), other('B')]));
    expect([shareOf(r, 'A'), shareOf(r, 'B'), r.my_amount_cents]).toEqual([33, 33, 34]);
  });

  it('100% Mãe sem "eu": a mãe fica com tudo e eu com 0', () => {
    const r = splitAmount(7990, weightsFromRule('percent', [other('M', { percent: 100 })]));
    expect(shareOf(r, 'M')).toBe(7990);
    expect(r.my_amount_cents).toBe(0);
  });

  it('1 centavo meio a meio: 0,5 arredonda para longe do zero, eu fico com 0', () => {
    const r = splitAmount(1, weightsFromRule('equal', [me(), other('P')]));
    expect(shareOf(r, 'P')).toBe(1);
    expect(r.my_amount_cents).toBe(0);
  });

  it('proporcional à renda 9.000 / 6.000 é 60/40, com proporções de 6 casas', () => {
    const list = [me({ income_cents: 900000 }), other('P', { income_cents: 600000 })];
    expect(ratiosOf('income_proportional', list)).toEqual([0.6, 0.4]);
    const r = splitAmount(10001, weightsFromRule('income_proportional', list));
    expect(shareOf(r, 'P')).toBe(4000);
    expect(r.my_amount_cents).toBe(6001);
  });

  it('renda total 0 deixa tudo com "eu"', () => {
    const list = [me({ income_cents: 0 }), other('P', { income_cents: 0 })];
    expect(splitAmount(1000, weightsFromRule('income_proportional', list)).my_amount_cents).toBe(
      1000,
    );
  });

  it('percentSum soma com 4 casas sem erro de ponto flutuante', () => {
    expect(
      percentSum([
        me({ percent: 33.3333 }),
        other('A', { percent: 33.3333 }),
        other('B', { percent: 33.3334 }),
      ]),
    ).toBe(100);
    expect(percentSum([me({ percent: 0.1 }), other('A', { percent: 0.2 })])).toBe(0.3);
  });
});

describe('split-cases.json, a mesma tabela do backend (BE-131)', () => {
  it.each(splitCases)(
    '$name',
    ({ method, participants, amount_cents, expected, my_amount_cents }) => {
      const r = splitAmount(amount_cents, weightsFromRule(method as SplitMethodName, participants));
      expect(r.shares.map((s) => s.amount_cents)).toEqual(expected);
      expect(r.my_amount_cents).toBe(my_amount_cents);
    },
  );

  it('de −500 a 500, em toda regra da tabela: soma igual ao valor e nenhum sinal oposto', () => {
    const wrong: string[] = [];
    for (const { name, method, participants } of splitCases) {
      const weights = weightsFromRule(method as SplitMethodName, participants);
      const hasSelf = weights.some((w) => w.is_self);
      for (let amount = -500; amount <= 500; amount++) {
        const { shares, my_amount_cents } = splitAmount(amount, weights);
        const sum =
          shares.reduce((s, x) => s + x.amount_cents, 0) + (hasSelf ? 0 : my_amount_cents);
        if (sum !== amount || shares.some((s) => s.amount_cents * amount < 0)) {
          wrong.push(`${name}: ${amount}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it('regra em que eu participo não muda: a diferença continua comigo', () => {
    const three = weightsFromRule('equal', [me(), other('A'), other('B')]);
    for (let amount = 2; amount <= 500; amount++) {
      const each = Math.round(amount / 3);
      expect(splitAmount(amount, three).my_amount_cents).toBe(amount - 2 * each);
    }
  });
});
