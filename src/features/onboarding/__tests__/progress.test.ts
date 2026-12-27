import { describe, expect, it } from 'vitest';
import { writePreference } from '@/lib/storage';
import { makeAccount, makeRecurring } from '@/test/factories';
import { fromPayday, suggestedPayday, upcomingDues } from '../lib/cycle-dates';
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
    writePreference('onboarding-skipped:ws-1', { a: 1 });
    expect(readSkipped('ws-1')).toEqual([]);
    writePreference('onboarding-skipped:ws-1', ['people', 'nada']);
    expect(readSkipped('ws-1')).toEqual(['people']);
    // O que se pulou num espaço não vale no outro (FE-140).
    expect(readSkipped('ws-2')).toEqual([]);
  });
});

describe('ciclo do salário (FE-117)', () => {
  it('vai do salário à véspera do próximo', () => {
    expect(fromPayday('2026-12-01', 28)).toEqual({
      start_date: '2026-12-28',
      end_date: '2027-01-27',
    });
    expect(fromPayday('2026-12-01', 5)).toEqual({
      start_date: '2026-12-05',
      end_date: '2027-01-04',
    });
  });

  it('dia 1 é o mês cheio', () => {
    expect(fromPayday('2027-02-01', 1)).toEqual({
      start_date: '2027-02-01',
      end_date: '2027-02-28',
    });
  });

  it('dia 31 vira o último dia nos meses curtos', () => {
    expect(fromPayday('2027-01-01', 31)).toEqual({
      start_date: '2027-01-31',
      end_date: '2027-02-27',
    });
    expect(fromPayday('2027-02-01', 31)).toEqual({
      start_date: '2027-02-28',
      end_date: '2027-03-30',
    });
  });

  it('sugere o dia da maior receita ativa com dia certo; sem nenhuma, dia 1', () => {
    const income = (amount_cents: number, day_of_month: number | null, archived_at?: string) =>
      makeRecurring({
        type: 'income',
        amount_cents,
        day_of_month,
        archived_at: archived_at ?? null,
      });
    expect(
      suggestedPayday([
        income(70000, 10),
        income(500000, 28),
        income(900000, null),
        income(900000, 3, '2026-01-01T00:00:00Z'),
        makeRecurring({ type: 'expense', amount_cents: 990000, day_of_month: 15 }),
      ]),
    ).toBe(28);
    expect(suggestedPayday([])).toBe(1);
  });

  it('lista em que data cai cada conta, em ordem, sem o que é pago pela fatura', () => {
    const card = makeAccount({ name: 'Cartão', kind: 'credit_card', closing_day: 28, due_day: 5 });
    const expense = (description: string, day_of_month: number | null, account_id?: string) =>
      makeRecurring({
        type: 'expense',
        description,
        day_of_month,
        account_id: account_id ?? null,
        starts_on_month: '2026-12-01',
        ends_on_month: null,
      });
    const dues = upcomingDues(
      fromPayday('2026-12-01', 28),
      '2026-12-01',
      [card, makeAccount({ name: 'Corrente', kind: 'checking', due_day: null })],
      [
        expense('Dia 1', 1),
        expense('Dia 20', 20),
        expense('Dia 29', 29),
        expense('Sem dia', null),
        expense('Assinatura', 8, card.id),
        { ...expense('Futuro', 8), starts_on_month: '2027-01-01' },
      ],
    );
    expect(dues.map((d) => [d.name, d.date])).toEqual([
      ['Dia 29', '2026-12-29'],
      ['Dia 1', '2027-01-01'],
      ['Cartão', '2027-01-05'],
      ['Dia 20', '2027-01-20'],
    ]);
  });
});
