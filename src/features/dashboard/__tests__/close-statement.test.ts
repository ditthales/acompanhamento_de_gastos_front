import { describe, expect, it } from 'vitest';
import type { StatementClosePreview } from '@/features/cycles/types';
import { differenceText, projectedAfter, statementDifference } from '../lib/close-statement';

const purchase = (id: string, amount_cents: number) => ({
  id,
  description: id,
  occurred_on: '2026-12-29',
  amount_cents,
  can_move: true,
});
const preview: StatementClosePreview = {
  projected_cents: 100000,
  projected_after_move_cents: 80000,
  next_cycle: { id: 'c2', label: 'jan' },
  leaving: [purchase('a', 30000), purchase('b', 5000)],
  entering: [purchase('c', 15000)],
};

describe('Fechamento da fatura (FE-162)', () => {
  it('a soma dos lançamentos acompanha só as compras marcadas', () => {
    expect(projectedAfter(preview, new Set())).toBe(100000);
    expect(projectedAfter(preview, new Set(['a']))).toBe(70000);
    expect(projectedAfter(preview, new Set(['a', 'b', 'c']))).toBe(
      preview.projected_after_move_cents,
    );
  });

  it('só uma fatura fechada tem diferença, para mais ou para menos', () => {
    const open = { closed_on: null, amount_cents: 500, projected_cents: 200 };
    expect(statementDifference(open)).toBe(0);
    expect(statementDifference({ ...open, closed_on: '2026-12-29' })).toBe(300);
    expect(
      statementDifference({ closed_on: '2026-12-29', amount_cents: 200, projected_cents: 500 }),
    ).toBe(-300);
  });

  it('a frase diz a direção, e some quando bate', () => {
    expect(differenceText(3000)?.replace(/\s/g, ' ')).toBe('R$ 30,00 a mais que os lançamentos');
    expect(differenceText(-3000)?.replace(/\s/g, ' ')).toBe('R$ 30,00 a menos que os lançamentos');
    expect(differenceText(0)).toBeNull();
  });
});
