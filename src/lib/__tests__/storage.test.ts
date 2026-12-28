import { afterEach, describe, expect, it } from 'vitest';
import {
  APP_STORAGE_PREFIX,
  clearAccountStorage,
  clearAppStorage,
  readPreference,
  removePreference,
  setPreferenceOwner,
  writePreference,
} from '../storage';

afterEach(() => {
  setPreferenceOwner(null);
  localStorage.clear();
});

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

  it('removePreference apaga só a chave pedida', () => {
    writePreference('a', 1);
    writePreference('b', 2);
    removePreference('a');
    expect(readPreference('a')).toBeNull();
    expect(readPreference('b')).toBe(2);
  });

  it('clearAppStorage apaga só as chaves do app', () => {
    writePreference('a', 1);
    writePreference('b', 2);
    localStorage.setItem('de-fora', 'x');
    clearAppStorage();
    expect(Object.keys(localStorage)).toEqual(['de-fora']);
  });
});

describe('preferências por conta (FE-172)', () => {
  it('o que é de uma não aparece na outra; o que é do aparelho vale para as duas', () => {
    setPreferenceOwner('ana');
    writePreference('split-by-category', { mercado: 'meio a meio' });
    writePreference('save-offline', false);
    setPreferenceOwner('bia');
    expect(readPreference('split-by-category')).toBeNull();
    expect(readPreference('save-offline')).toBe(false);
    setPreferenceOwner('ana');
    expect(readPreference('split-by-category')).toEqual({ mercado: 'meio a meio' });
  });

  it('o que já estava gravado passa para a primeira conta que abrir', () => {
    writePreference('split-by-category', 'antiga');
    writePreference('install-invite', 'do aparelho');
    writePreference('workspace:bia', 'espaço da Bia');
    setPreferenceOwner('ana');
    expect(readPreference('split-by-category')).toBe('antiga');
    setPreferenceOwner('bia');
    expect(readPreference('split-by-category')).toBeNull();
    expect(readPreference('install-invite')).toBe('do aparelho');
    expect(readPreference('workspace:bia')).toBe('espaço da Bia');
  });

  it('a preferência antiga não passa por cima da que a conta já tem', () => {
    setPreferenceOwner('ana');
    writePreference('split-by-category', 'nova');
    localStorage.setItem(`${APP_STORAGE_PREFIX}split-by-category`, '"antiga"');
    setPreferenceOwner('ana');
    expect(readPreference('split-by-category')).toBe('nova');
  });

  it('clearAccountStorage apaga só o de uma conta', () => {
    for (const user of ['ana', 'bia']) {
      setPreferenceOwner(user);
      writePreference('split-by-category', user);
      writePreference(`workspace:${user}`, 'w');
      writePreference(`last-account:${user}:w`, 'c');
    }
    writePreference('app-badge', false);
    clearAccountStorage('ana');
    expect(Object.keys(localStorage).sort()).toEqual([
      `${APP_STORAGE_PREFIX}app-badge`,
      `${APP_STORAGE_PREFIX}last-account:bia:w`,
      `${APP_STORAGE_PREFIX}u:bia:split-by-category`,
      `${APP_STORAGE_PREFIX}workspace:bia`,
    ]);
  });
});
