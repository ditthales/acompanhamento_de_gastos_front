import { describe, expect, it } from 'vitest';
import { changeVsAverage, highlights } from '../lib/change';
import {
  periodProblem,
  readCompareParams,
  toReportQuery,
  writePeriod,
} from '../lib/compare-params';
import type { ComparedCategory, ComparedCycle, CycleComparison } from '../types';

const cycle = (n: number, status: ComparedCycle['status']): ComparedCycle => ({
  id: `c${n}`,
  label: `ciclo ${n}`,
  reference_month: `2026-0${n}-01`,
  status,
  income_cents: 0,
  expense_cents: 0,
  net_cents: 0,
});

const category = (name: string, values: number[], average: number): ComparedCategory => ({
  category_id: name,
  name,
  color: null,
  values_cents: values,
  total_cents: values.reduce((sum, v) => sum + v, 0),
  average_cents: average,
});

describe('changeVsAverage', () => {
  it('diz quanto passou ou faltou, em dinheiro e em fração', () => {
    expect(changeVsAverage(13500, 10000)).toEqual({ diffCents: 3500, ratio: 0.35 });
    expect(changeVsAverage(6000, 10000)).toEqual({ diffCents: -4000, ratio: -0.4 });
  });

  it.each([0, -500])('média %i não tem porcentagem', (average) => {
    expect(changeVsAverage(1000, average).ratio).toBeNull();
  });
});

describe('highlights', () => {
  const report = (cycles: ComparedCycle[], categories: ComparedCategory[]): CycleComparison => ({
    share: 'total',
    cycles,
    categories,
  });
  const started = [cycle(1, 'closed'), cycle(2, 'open'), cycle(3, 'planned')];

  it('ordena pela diferença em dinheiro e deixa de fora o que quase não mudou', () => {
    const items = highlights(
      report(started, [
        category('igual', [100, 100, 0], 100),
        category('quase', [100000, 104000, 0], 102000),
        category('pequena', [100, 300, 0], 200),
        category('grande', [90000, 10000, 0], 50000),
      ]),
    );
    expect(items.map((i) => i.name)).toEqual(['grande', 'pequena']);
    expect(items[0]).toMatchObject({ valueCents: 10000, diffCents: -40000, ratio: -0.8 });
  });

  it('mostra no máximo quatro', () => {
    const many = [1, 2, 3, 4, 5].map((n) => category(`c${n}`, [0, n * 100, 0], n * 50));
    expect(highlights(report(started, many))).toHaveLength(4);
  });

  it('não existe sem ciclo atual nem com um ciclo só já começado', () => {
    const one = [category('x', [100, 300], 200)];
    expect(highlights(report([cycle(1, 'closed'), cycle(2, 'closed')], one))).toEqual([]);
    expect(highlights(report([cycle(2, 'open'), cycle(3, 'planned')], one))).toEqual([]);
  });
});

describe('parâmetros da URL', () => {
  const read = (query: string) => readCompareParams(new URLSearchParams(query));

  it('vazia, é o padrão: 6 ciclos, total, por categoria', () => {
    expect(read('')).toEqual({
      period: { last: 6 },
      groupBy: 'category',
      share: 'total',
      category: null,
    });
  });

  it.each(['last=7', 'last=abc', 'from=2026-01', 'from=2026-13&to=2026-12', 'from=x&to=y'])(
    'o que não vale (%s) cai no padrão',
    (query) => expect(read(query).period).toEqual({ last: 6 }),
  );

  it('trocar o período guarda o resto e tira o período anterior', () => {
    const range = writePeriod(new URLSearchParams('last=12&share=mine'), {
      from: '2026-01',
      to: '2026-03',
    });
    expect(range.toString()).toBe('share=mine&from=2026-01&to=2026-03');
    expect(writePeriod(range, { last: 24 }).toString()).toBe('share=mine&last=24');
    expect(writePeriod(range, { last: 6 }).toString()).toBe('share=mine');
  });

  it('recusa intervalo ao contrário ou com mais de 24 meses', () => {
    expect(periodProblem({ from: '2026-02', to: '2026-01' })).toBe('inverted');
    expect(periodProblem({ from: '2025-01', to: '2027-01' })).toBe('tooLong');
    expect(periodProblem({ from: '2025-01', to: '2026-12' })).toBeNull();
    expect(periodProblem({ last: 24 })).toBeNull();
  });

  it('manda os meses como dia 1 e o share sempre', () => {
    expect(toReportQuery(read('from=2026-01&to=2026-03&group_by=parent'))).toEqual({
      from: '2026-01-01',
      to: '2026-03-01',
      group_by: 'parent',
      share: 'total',
    });
    expect(toReportQuery(read('last=12&share=mine'))).toEqual({
      last: 12,
      group_by: 'category',
      share: 'mine',
    });
  });
});
