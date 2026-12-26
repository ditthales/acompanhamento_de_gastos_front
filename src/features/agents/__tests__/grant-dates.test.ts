import { describe, expect, it } from 'vitest';
import { createdOn, expiry, lastUse } from '../lib/grant-dates';

const ZONE = 'America/Sao_Paulo';
/** 26/12/2026, 22h em São Paulo: em UTC já é dia 27. */
const now = new Date('2026-12-27T01:00:00Z');
const token = (expires_at: string) => ({ kind: 'token' as const, expires_at });

describe('expiry', () => {
  it.each([
    ['2027-03-26T12:00:00Z', 'Vence em 26/03/2027', false],
    ['2027-01-03T12:00:00Z', 'Vence em 03/01/2027', false],
    ['2027-01-02T12:00:00Z', 'Vence em 7 dias', true],
    ['2026-12-31T12:00:00Z', 'Vence em 5 dias', true],
    ['2026-12-27T12:00:00Z', 'Vence amanhã', true],
    ['2026-12-27T02:00:00Z', 'Vence hoje', true],
    ['2026-12-27T00:59:00Z', 'Venceu em 26/12/2026', true],
  ])('%s → %s', (expiresAt, text, highlight) => {
    expect(expiry(token(expiresAt), ZONE, now)).toEqual({ text, highlight });
  });

  it('o do OAuth se renova com o uso', () => {
    const grant = { kind: 'oauth' as const, expires_at: '2027-01-25T12:00:00Z' };
    expect(expiry(grant, ZONE, now).text).toBe('Vence em 25/01/2027 se não for usado');
  });
});

describe('lastUse', () => {
  it.each([
    [null, 'Nunca usado', true],
    ['2026-12-27T00:30:00Z', 'Usado hoje', false],
    ['2026-12-26T02:00:00Z', 'Usado ontem', false],
    ['2026-12-10T12:00:00Z', 'Usado em 10/12/2026', false],
  ])('%s → %s', (usedAt, text, highlight) => {
    expect(lastUse(usedAt, ZONE, now)).toEqual({ text, highlight });
  });
});

it('a data de criação usa o fuso da pessoa', () => {
  expect(createdOn('2026-12-27T01:00:00Z', ZONE)).toBe('26/12/2026');
});
