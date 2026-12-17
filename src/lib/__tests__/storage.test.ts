import { afterEach, describe, expect, it } from 'vitest';
import { APP_STORAGE_PREFIX, clearAppStorage, readPreference, writePreference } from '../storage';

afterEach(() => localStorage.clear());

describe('preferências no localStorage', () => {
  it('grava e lê com o prefixo do app', () => {
    writePreference('last-account', { id: 'acc-1' });
    expect(localStorage.getItem(`${APP_STORAGE_PREFIX}last-account`)).toBe('{"id":"acc-1"}');
    expect(readPreference('last-account')).toEqual({ id: 'acc-1' });
  });

  it('chave ausente ou JSON estragado dá null', () => {
    expect(readPreference('nada')).toBeNull();
    localStorage.setItem(`${APP_STORAGE_PREFIX}ruim`, '{');
    expect(readPreference('ruim')).toBeNull();
  });

  it('clearAppStorage apaga só as chaves do app', () => {
    writePreference('a', 1);
    writePreference('b', 2);
    localStorage.setItem('de-fora', 'x');
    clearAppStorage();
    expect(Object.keys(localStorage)).toEqual(['de-fora']);
  });
});
