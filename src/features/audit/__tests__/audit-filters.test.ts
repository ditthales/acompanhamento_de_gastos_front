import { describe, expect, it } from 'vitest';
import {
  activeAuditFilters,
  clearAuditFilters,
  invalidAuditPeriod,
  itemHistoryPath,
  readAuditFilters,
  toAuditQuery,
  writeAuditFilter,
} from '../lib/audit-filters';

const ID = 'f5000000-0000-4000-8000-000000000001';
const read = (query: string) => readAuditFilters(new URLSearchParams(query));

describe('Filtros do histórico na URL (FE-130)', () => {
  it('lê, grava e manda só o que está ligado', () => {
    const query = `user_id=${ID}&source=agent&type=reservas&from=2026-12-01&to=2026-12-20`;
    const filters = read(query);
    expect(activeAuditFilters(filters)).toBe(5);
    expect(toAuditQuery(filters)).toEqual({
      user_id: ID,
      source: 'agent',
      from: '2026-12-01',
      to: '2026-12-20',
      table: ['goals', 'goal_cycle_plans', 'goal_movements'],
    });
    const next = writeAuditFilter(new URLSearchParams(query), 'source', null);
    expect(read(next.toString()).source).toBeNull();
    expect(writeAuditFilter(next, 'source', 'app').get('source')).toBe('app');
    expect(toAuditQuery(read(''))).toEqual({});
  });

  it('ignora o que não vale', () => {
    const filters = read('user_id=eu&source=robo&type=toString&row_id=1&from=ontem&to=0002-01-01');
    expect(Object.values(filters).every((value) => value === null)).toBe(true);
  });

  it('limpar mantém o item, que não conta como filtro', () => {
    const params = new URL(itemHistoryPath(ID), 'http://x').searchParams;
    params.set('source', 'app');
    const cleared = clearAuditFilters(params);
    expect(cleared.toString()).toBe(`row_id=${ID}`);
    expect(activeAuditFilters(readAuditFilters(cleared))).toBe(0);
  });

  it('período invertido', () => {
    expect(invalidAuditPeriod(read('from=2026-12-02&to=2026-12-01'))).toBe(true);
    expect(invalidAuditPeriod(read('from=2026-12-01&to=2026-12-01'))).toBe(false);
  });
});
