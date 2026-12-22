import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { invalidateCycle, keys } from '../keys';
import { shouldRetry } from '../query-client';
import { ApiError } from '../errors';

describe('keys', () => {
  it('toda chave do workspace começa por ws', () => {
    expect(keys.summary('w', 'c')).toEqual(['ws', 'w', 'cycles', 'c', 'summary']);
    expect(keys.transactions('w', { cycle_id: 'c' })).toEqual([
      'ws',
      'w',
      'transactions',
      { cycle_id: 'c' },
    ]);
  });
});

describe('invalidateCycle', () => {
  it('invalida tudo do ciclo, os lançamentos e o que passa para os outros ciclos, e nada além disso', async () => {
    const qc = new QueryClient();
    const seed = [
      keys.cycle('w', 'c1'),
      keys.summary('w', 'c1'),
      keys.checklist('w', 'c1'),
      keys.transactions('w', { cycle_id: 'c1' }),
      keys.summary('w', 'c2'),
      keys.checklist('w', 'c2'),
      keys.statements('w', 'c2'),
      keys.peopleBalances('w', 'c2'),
      keys.cycle('w', 'c2'),
      keys.categoryTotals('w', 'c2', {}),
      keys.accounts('w'),
      keys.transactions('outro', {}),
    ];
    for (const key of seed) qc.setQueryData(key, 1);

    await invalidateCycle(qc, 'w', 'c1');

    const invalid = (key: readonly unknown[]) => qc.getQueryState(key)?.isInvalidated;
    expect(invalid(keys.cycle('w', 'c1'))).toBe(true);
    expect(invalid(keys.summary('w', 'c1'))).toBe(true);
    expect(invalid(keys.checklist('w', 'c1'))).toBe(true);
    expect(invalid(keys.transactions('w', { cycle_id: 'c1' }))).toBe(true);
    // A dívida e o resto da fatura de c1 passam para c2 (FE-082).
    expect(invalid(keys.summary('w', 'c2'))).toBe(true);
    expect(invalid(keys.checklist('w', 'c2'))).toBe(true);
    expect(invalid(keys.statements('w', 'c2'))).toBe(true);
    expect(invalid(keys.peopleBalances('w', 'c2'))).toBe(true);
    expect(invalid(keys.cycle('w', 'c2'))).toBe(false);
    expect(invalid(keys.categoryTotals('w', 'c2', {}))).toBe(false);
    expect(invalid(keys.accounts('w'))).toBe(false);
    expect(invalid(keys.transactions('outro', {}))).toBe(false);
  });
});

describe('shouldRetry', () => {
  const err = (status: number) => new ApiError({ status, code: 'X', message: 'x' });
  it('não repete 4xx; repete 5xx e rede até 2 vezes', () => {
    expect(shouldRetry(0, err(404))).toBe(false);
    expect(shouldRetry(0, err(429))).toBe(false);
    expect(shouldRetry(0, err(500))).toBe(true);
    expect(shouldRetry(1, err(0))).toBe(true);
    expect(shouldRetry(2, err(503))).toBe(false);
  });
});
