import { describe, expect, it } from 'vitest';
import { writePreference } from '@/lib/storage';
import { alignedToClosing, fullMonth } from '../lib/cycle-dates';
import { firstPending, readSkipped, visibleSteps } from '../lib/progress';

const none = { accounts: 0, people: 0, split: 0, recurring: 0 };

describe('progresso do primeiro acesso', () => {
  it('começa no primeiro passo vazio que não foi pulado', () => {
    expect(firstPending(none, [])).toBe('accounts');
    expect(firstPending({ ...none, accounts: 2 }, [])).toBe('people');
    expect(firstPending(none, ['accounts'])).toBe('people');
    expect(firstPending({ ...none, accounts: 1, people: 1 }, [])).toBe('split');
    expect(firstPending(none, ['accounts', 'people'])).toBe('recurring');
    expect(firstPending(none, ['accounts', 'people', 'recurring'])).toBe('cycle');
  });

  it('a divisão só entra com alguma pessoa', () => {
    expect(visibleSteps(none)).not.toContain('split');
    expect(visibleSteps({ ...none, people: 1 })).toContain('split');
  });

  it('ignora uma preferência estragada', () => {
    writePreference('onboarding-skipped', { a: 1 });
    expect(readSkipped()).toEqual([]);
    writePreference('onboarding-skipped', ['people', 'nada']);
    expect(readSkipped()).toEqual(['people']);
  });
});

describe('datas do primeiro ciclo', () => {
  it('mês cheio vai do dia 1 ao último', () => {
    expect(fullMonth('2027-02-01')).toEqual({ start_date: '2027-02-01', end_date: '2027-02-28' });
  });

  it('alinha ao fechamento: começa no dia seguinte e termina no próximo', () => {
    expect(alignedToClosing('2026-12-01', 4)).toEqual({
      start_date: '2026-12-05',
      end_date: '2027-01-04',
    });
    expect(alignedToClosing('2027-01-01', 30)).toEqual({
      start_date: '2027-01-31',
      end_date: '2027-02-28',
    });
  });

  it('fechamento no último dia do mês é o próprio mês cheio', () => {
    expect(alignedToClosing('2026-12-01', 31)).toEqual(fullMonth('2026-12-01'));
    expect(alignedToClosing('2027-02-01', 28)).toEqual(fullMonth('2027-02-01'));
  });
});
