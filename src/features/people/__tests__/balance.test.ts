import { describe, expect, it } from 'vitest';
import type { PersonBalances } from '@/features/settlements/types';
import { balanceLines, linkedCycles, type BalanceAmounts } from '../balance';

const zero: BalanceAmounts = {
  owed_cents: 0,
  i_owe_cents: 0,
  received_cents: 0,
  paid_cents: 0,
  carried_in_cents: 0,
  carried_out_cents: 0,
  forecast_in_cents: 0,
};
const sum = (b: BalanceAmounts) => balanceLines(b).reduce((total, l) => total + l.cents, 0);

describe('balanceLines (FE-084)', () => {
  it('em toda combinação, mostra só as linhas diferentes de zero, e elas somam o saldo', () => {
    const fields = Object.keys(zero) as (keyof BalanceAmounts)[];
    for (let mask = 0; mask < 2 ** fields.length; mask += 1) {
      const b = { ...zero };
      fields.forEach((f, i) => {
        if (mask & (1 << i)) b[f] = 100 * 3 ** i;
      });
      expect(balanceLines(b)).toHaveLength(fields.filter((f) => b[f] !== 0).length);
      expect(sum(b)).toBe(
        b.owed_cents -
          b.i_owe_cents -
          b.received_cents +
          b.paid_cents +
          b.carried_in_cents -
          b.carried_out_cents +
          b.forecast_in_cents,
      );
    }
  });

  it('acerto que eu paguei soma, com outro nome', () => {
    expect(balanceLines({ ...zero, i_owe_cents: 3000, paid_cents: 1000 })).toEqual([
      { kind: 'iOwe', cents: -3000 },
      { kind: 'paidByMe', cents: 1000 },
    ]);
  });
});

type Cycle = PersonBalances['cycles'][number];
const cycle = (month: number, status: Cycle['status'], amounts: Partial<Cycle> = {}): Cycle => ({
  ...zero,
  deferred_cents: 0,
  cycle_id: `c${month}`,
  label: `m${month}`,
  reference_month: `2026-${String(month).padStart(2, '0')}-01`,
  status,
  settled_cents: 0,
  balance_cents: 0,
  agreed_cents: null,
  pending_cents: 0,
  ...amounts,
});

describe('linkedCycles (FE-084)', () => {
  it('liga quem passou a quem recebeu, pelos dois lados', () => {
    const cycles = [
      cycle(12, 'open', { carried_in_cents: 700 }),
      cycle(11, 'closed', { carried_in_cents: 900, carried_out_cents: 700 }),
      cycle(10, 'closed', { carried_out_cents: 900 }),
    ];
    expect(linkedCycles(cycles, 'c12')).toMatchObject({ carriedIn: 'm11' });
    expect(linkedCycles(cycles, 'c11')).toMatchObject({ carriedIn: 'm10', carriedOut: 'm12' });
    expect(linkedCycles(cycles, 'c10')).toMatchObject({ carriedOut: 'm11' });
  });

  it('com duas origens somadas, não inventa o nome', () => {
    const cycles = [
      cycle(12, 'open', { carried_in_cents: 1600 }),
      cycle(11, 'closed', { carried_out_cents: 700 }),
      cycle(10, 'closed', { carried_out_cents: 900 }),
    ];
    expect(linkedCycles(cycles, 'c12').carriedIn).toBeUndefined();
    expect(linkedCycles(cycles, 'c11').carriedOut).toBeUndefined();
  });

  it('o previsto vem do ciclo não fechado logo antes', () => {
    const cycles = [
      cycle(12, 'planned', { forecast_in_cents: 900 }),
      cycle(11, 'open', { balance_cents: 2300, agreed_cents: 1400 }),
      cycle(10, 'closed'),
    ];
    expect(linkedCycles(cycles, 'c12').forecast).toBe('m11');
    expect(linkedCycles(cycles, 'c99')).toEqual({});
  });
});
