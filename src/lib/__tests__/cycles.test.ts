import { describe, expect, it } from 'vitest';
import { cycleBadge } from '../cycles';

const open = { status: 'open' as const, reference_month: '2026-12-01' };

describe('cycleBadge', () => {
  it('open é Atual e closed é Fechado', () => {
    expect(cycleBadge(open, open)).toBe('current');
    expect(cycleBadge({ status: 'closed', reference_month: '2026-11-01' }, open)).toBe('closed');
  });

  it('planned posterior ao atual é Planejado', () => {
    expect(cycleBadge({ status: 'planned', reference_month: '2027-01-01' }, open)).toBe('planned');
  });

  it('planned anterior ao atual é Reaberto', () => {
    expect(cycleBadge({ status: 'planned', reference_month: '2026-10-01' }, open)).toBe('reopened');
  });

  it('sem ciclo atual, todo planned é Planejado', () => {
    expect(cycleBadge({ status: 'planned', reference_month: '2026-10-01' }, null)).toBe('planned');
    expect(cycleBadge({ status: 'planned', reference_month: '2027-01-01' }, undefined)).toBe(
      'planned',
    );
  });
});
