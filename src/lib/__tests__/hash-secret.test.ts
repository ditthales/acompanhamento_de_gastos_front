import { describe, expect, it } from 'vitest';
import { parseHashSecret } from '../hash-secret';

describe('parseHashSecret', () => {
  it.each([
    ['#convite=abc', 'abc'],
    ['convite=abc', 'abc'],
    ['#x=1&convite=a_b-c', 'a_b-c'],
    ['#convite=', null],
    ['#outro=abc', null],
    ['', null],
  ])('%s → %s', (hash, expected) => {
    expect(parseHashSecret(hash, 'convite')).toBe(expected);
  });
});
