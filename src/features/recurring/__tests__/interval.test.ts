import { describe, expect, it } from 'vitest';
import { intervalText, repeatOf, type IntervalUnit } from '../lib/interval';

const every = (interval_count: number, interval_unit: IntervalUnit) => ({
  interval_count,
  interval_unit,
});

describe('intervalo do recorrente (FE-188)', () => {
  it.each([
    [every(1, 'month'), 'monthly', 'Todo mês'],
    [every(3, 'month'), 'quarterly', 'A cada 3 meses'],
    [every(6, 'month'), 'semiannual', 'A cada 6 meses'],
    [every(1, 'year'), 'annual', 'Todo ano'],
    [every(12, 'month'), 'annual', 'Todo ano'],
    [every(2, 'year'), 'custom', 'A cada 2 anos'],
    [every(45, 'day'), 'custom', 'A cada 45 dias'],
    [every(1, 'week'), 'custom', 'Toda semana'],
  ] as const)('%j', (interval, repeat, text) => {
    expect(repeatOf(interval)).toBe(repeat);
    expect(intervalText(interval)).toBe(text);
  });
});
