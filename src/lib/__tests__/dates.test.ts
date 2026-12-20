import { describe, expect, it } from 'vitest';
import {
  todayIn,
  addDays,
  addMonths,
  clampDay,
  cycleBadge,
  defaultLabel,
  formatDate,
  formatMonth,
  monthsBetween,
  parseIsoDate,
  toIsoDate,
} from '../dates';

describe('formatDate / formatMonth', () => {
  it('formata a data civil sem aplicar fuso', () => {
    expect(formatDate('2026-12-15')).toBe('15/12/2026');
    expect(formatDate('2026-01-01')).toBe('01/01/2026');
    expect(formatDate('2026-12-15T23:30:00-03:00')).toBe('15/12/2026');
  });

  it('formata o mês de referência', () => {
    expect(formatMonth('2026-12-01')).toBe('dez/26');
    expect(formatMonth('2027-01-01')).toBe('jan/27');
    expect(formatMonth('2030-03-01')).toBe('mar/30');
  });

  it('data inválida é erro', () => {
    expect(() => parseIsoDate('15/12/2026')).toThrow(RangeError);
  });

  it('toIsoDate preenche com zeros', () => {
    expect(toIsoDate({ year: 2026, month: 2, day: 3 })).toBe('2026-02-03');
  });
});

describe('clampDay', () => {
  it('limita ao último dia do mês', () => {
    expect(clampDay(2026, 2, 31)).toBe(28);
    expect(clampDay(2028, 2, 31)).toBe(29);
    expect(clampDay(2026, 4, 31)).toBe(30);
    expect(clampDay(2026, 12, 31)).toBe(31);
    expect(clampDay(2026, 12, 15)).toBe(15);
    expect(clampDay(2026, 12, 0)).toBe(1);
  });
});

describe('addMonths / monthsBetween', () => {
  it('soma meses com o dia limitado', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-12-01', 1)).toBe('2027-01-01');
    expect(addMonths('2026-12-15', 13)).toBe('2028-01-15');
    expect(addMonths('2027-01-01', -1)).toBe('2026-12-01');
    expect(addMonths('2026-03-31', -13)).toBe('2025-02-28');
  });

  it('conta meses entre meses de referência', () => {
    expect(monthsBetween('2026-07-01', '2026-12-01')).toBe(5);
    expect(monthsBetween('2026-12-01', '2027-02-01')).toBe(2);
    expect(monthsBetween('2026-12-01', '2026-07-01')).toBe(-5);
    expect(monthsBetween('2026-12-01', '2026-12-01')).toBe(0);
  });
});

describe('defaultLabel', () => {
  it('mesmo ano', () => {
    expect(defaultLabel('2026-11-10', '2026-12-09')).toBe('nov-dez-26');
  });

  it('anos diferentes', () => {
    expect(defaultLabel('2026-12-10', '2027-01-09')).toBe('dez-26-jan-27');
  });

  it('início e fim no mesmo mês', () => {
    expect(defaultLabel('2026-12-01', '2026-12-31')).toBe('dez-26');
  });
});

const open = { status: 'open' as const, reference_month: '2026-12-01' };

describe('cycleBadge', () => {
  it('open é Atual e closed é Fechado', () => {
    expect(cycleBadge(open, open)).toBe('current');
    expect(cycleBadge({ status: 'closed', reference_month: '2026-11-01' }, open)).toBe('closed');
  });

  it('planned posterior ao atual é Planejado', () => {
    expect(cycleBadge({ status: 'planned', reference_month: '2027-01-01' }, open)).toBe('planned');
  });

  it('planned anterior ao atual é Reaberto', () => {
    expect(cycleBadge({ status: 'planned', reference_month: '2026-10-01' }, open)).toBe('reopened');
  });

  it('sem ciclo atual, todo planned é Planejado', () => {
    expect(cycleBadge({ status: 'planned', reference_month: '2026-10-01' }, null)).toBe('planned');
    expect(cycleBadge({ status: 'planned', reference_month: '2027-01-01' }, undefined)).toBe(
      'planned',
    );
  });
});

describe('addDays', () => {
  it('soma e subtrai dias atravessando mês, ano e fevereiro bissexto', () => {
    expect(addDays('2027-01-04', 1)).toBe('2027-01-05');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
  });
});

describe('todayIn', () => {
  it('usa o fuso do usuário: 02:00 UTC ainda é o dia anterior em São Paulo', () => {
    const now = new Date('2027-01-11T02:00:00Z');
    expect(todayIn('America/Sao_Paulo', now)).toBe('2027-01-10');
    expect(todayIn('UTC', now)).toBe('2027-01-11');
  });
});
