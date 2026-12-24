import { describe, expect, it } from 'vitest';
import { defaultDates, defaultEnd, defaultReferenceMonth } from '../lib/cycle-defaults';

const dec = { reference_month: '2026-12-01', start_date: '2026-12-05', end_date: '2027-01-04' };
const nov = { reference_month: '2026-11-01', start_date: '2026-11-05', end_date: '2026-12-04' };

describe('padrões do Novo ciclo (FE-031)', () => {
  it('último ciclo terminando em 04/01/2027 → 05/01/2027 a 04/02/2027, jan-fev-27', () => {
    const month = defaultReferenceMonth([nov, dec], '2026-12-20');
    expect(month).toBe('2027-01-01');
    expect(defaultDates([nov, dec], month)).toEqual({
      start_date: '2027-01-05',
      end_date: '2027-02-04',
      label: 'jan-fev-27',
    });
  });

  it('sem ciclo anterior: do dia 1 ao último dia do mês', () => {
    expect(defaultReferenceMonth([], '2026-12-20')).toBe('2026-12-01');
    expect(defaultDates([], '2027-02-01')).toEqual({
      start_date: '2027-02-01',
      end_date: '2027-02-28',
      label: 'fev-27',
    });
  });

  it('o mês padrão segue o maior reference_month, não a ordem da lista', () => {
    expect(defaultReferenceMonth([dec, nov], '2026-12-20')).toBe('2027-01-01');
  });

  it('o anterior é o último ciclo antes do mês escolhido', () => {
    expect(defaultDates([nov, dec], '2026-12-01').start_date).toBe('2026-12-05');
  });

  it('fim = início + 1 mês − 1 dia, com o dia limitado como no backend', () => {
    expect(defaultEnd('2027-01-31')).toBe('2027-02-27');
    expect(defaultEnd('2027-01-01')).toBe('2027-01-31');
    expect(defaultEnd('2026-12-05')).toBe('2027-01-04');
  });

  it('mês escolhido que pula meses: o início pula junto (FE-118)', () => {
    expect(defaultDates([nov, dec], '2027-03-01')).toEqual({
      start_date: '2027-03-05',
      end_date: '2027-04-04',
      label: 'mar-abr-27',
    });
  });

  it('salário dia 30: depois de fevereiro volta ao dia 30 (FE-118)', () => {
    const jan = {
      reference_month: '2027-01-01',
      start_date: '2027-01-30',
      end_date: '2027-02-27',
    };
    const feb = { reference_month: '2027-02-01', ...defaultDates([jan], '2027-02-01') };
    expect([feb.start_date, feb.end_date]).toEqual(['2027-02-28', '2027-03-29']);
    const mar = defaultDates([jan, feb], '2027-03-01');
    expect([mar.start_date, mar.end_date]).toEqual(['2027-03-30', '2027-04-29']);
  });

  it('salário dia 28: fevereiro inteiro não confunde o dia (FE-118)', () => {
    const jan = {
      reference_month: '2027-01-01',
      start_date: '2027-01-28',
      end_date: '2027-02-27',
    };
    expect(defaultDates([jan], '2027-02-01')).toMatchObject({
      start_date: '2027-02-28',
      end_date: '2027-03-27',
    });
  });
});
