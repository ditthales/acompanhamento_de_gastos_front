import { describe, expect, it } from 'vitest';
import { installmentLabel } from '../installments';

describe('installmentLabel', () => {
  it('mostra parcela e total', () => {
    expect(installmentLabel(6, 10)).toBe('6/10');
    expect(installmentLabel(1, 1)).toBe('1/1');
  });
});
