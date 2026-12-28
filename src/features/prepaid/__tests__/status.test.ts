import { describe, expect, it } from 'vitest';
import { prepaidStatus, sharedPrepaidStatus } from '../lib/status';

const base = {
  balance_cents: 42000,
  topup_cents: 80000,
  overdue_topup_on: null,
  next_topup_on: '2027-01-01',
  per_day_cents: 8400,
  last_checked_on: '2026-12-20',
};
const line = (fields: Partial<Parameters<typeof prepaidStatus>[0]> = {}) => {
  const status = prepaidStatus({ ...base, ...fields });
  return status && [status.tone, status.text.replace(/\s/g, ' ')];
};

describe('prepaidStatus (FE-165)', () => {
  it('a recarga atrasada vem antes de tudo, até do saldo negativo', () => {
    const late = { overdue_topup_on: '2027-01-01', next_topup_on: '2027-02-01' };
    const text = 'Recarga de R$ 800,00 prevista para 01/01';
    expect(line({ ...late, per_day_cents: null })).toEqual(['attention', text]);
    expect(line({ ...late, per_day_cents: null, balance_cents: -100 })).toEqual([
      'attention',
      text,
    ]);
  });

  it('saldo negativo, com ou sem recarga cadastrada', () => {
    const text = 'Confira o saldo: pode faltar uma recarga';
    const none = { topup_cents: null, next_topup_on: null };
    expect(line({ balance_cents: -100, per_day_cents: null })).toEqual(['attention', text]);
    expect(line({ ...none, balance_cents: -100, per_day_cents: null })).toEqual([
      'attention',
      text,
    ]);
  });

  it('valor por dia, e só a data quando não sobrou nada', () => {
    expect(line()).toEqual(['neutral', 'R$ 84,00 por dia até 01/01']);
    expect(line({ balance_cents: 0, per_day_cents: null })).toEqual([
      'neutral',
      'Próxima recarga em 01/01',
    ]);
  });

  it('sem recarga cadastrada, quando o saldo foi conferido', () => {
    const none = { topup_cents: null, next_topup_on: null, per_day_cents: null };
    expect(line(none)).toEqual(['neutral', 'Conferido em 20/12']);
    expect(line({ ...none, last_checked_on: null })).toBeNull();
  });
});

describe('sharedPrepaidStatus (FE-167)', () => {
  const shared = { ...base, overdue_topup_on: null as string | null };
  const text = (fields: Partial<typeof shared> = {}) =>
    sharedPrepaidStatus({ ...shared, ...fields })?.replace(/\s/g, ' ');

  it('nunca diz o valor da recarga, nem pede para conferir', () => {
    expect(text()).toBe('R$ 84,00 por dia até 01/01');
    expect(text({ overdue_topup_on: '2027-01-01' })).toBe('Recarga prevista para 01/01');
    expect(text({ balance_cents: -1 })).toBe('Saldo negativo');
  });
});
