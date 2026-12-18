import { describe, expect, it } from 'vitest';
import { makeAccount } from '@/test/factories';
import { applySortOrder, nextSortOrder, reorderAccounts } from '../order';

const a = makeAccount({ id: 'a', name: 'A', sort_order: 1 });
const b = makeAccount({ id: 'b', name: 'B', sort_order: 2 });
const c = makeAccount({ id: 'c', name: 'C', kind: 'checking', sort_order: 3 });
const d = makeAccount({ id: 'd', name: 'D', sort_order: 4 });

describe('reorderAccounts', () => {
  it('muda só o trecho entre a origem e o destino', () => {
    expect(reorderAccounts([a, b, c, d], 'a', 'b')).toEqual([
      { id: 'b', sort_order: 1 },
      { id: 'a', sort_order: 2 },
    ]);
  });

  it('a ordem é global: contas de outro tipo no caminho também andam', () => {
    expect(reorderAccounts([a, b, c, d], 'd', 'a')).toEqual([
      { id: 'd', sort_order: 1 },
      { id: 'a', sort_order: 2 },
      { id: 'b', sort_order: 3 },
      { id: 'c', sort_order: 4 },
    ]);
  });

  it('renumera posições repetidas (contas criadas com sort_order 0) e ignora arquivadas', () => {
    const x = makeAccount({ id: 'x', name: 'X', sort_order: 0 });
    const y = makeAccount({ id: 'y', name: 'Y', sort_order: 0 });
    const old = makeAccount({ id: 'old', sort_order: 0, archived_at: '2026-01-01T00:00:00Z' });
    expect(reorderAccounts([y, old, x], 'y', 'x')).toEqual([
      { id: 'y', sort_order: 1 },
      { id: 'x', sort_order: 2 },
    ]);
  });

  it('soltar no mesmo lugar ou em id desconhecido não muda nada', () => {
    expect(reorderAccounts([a, b], 'a', 'a')).toEqual([]);
    expect(reorderAccounts([a, b], 'a', 'z')).toEqual([]);
  });
});

describe('applySortOrder e nextSortOrder', () => {
  it('aplica as posições novas e calcula a próxima livre', () => {
    const next = applySortOrder([a, b], [{ id: 'b', sort_order: 1 }]);
    expect(next.map((x) => x.sort_order)).toEqual([1, 1]);
    expect(nextSortOrder([a, d])).toBe(5);
    expect(nextSortOrder([])).toBe(1);
  });
});
