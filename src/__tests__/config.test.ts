import { describe, expect, it } from 'vitest';
import { ConfigError, parseConfig } from '@/config';

describe('parseConfig', () => {
  it('aceita URL absoluta e tira a barra do final', () => {
    expect(parseConfig({ VITE_API_URL: 'https://api.exemplo.com/' })).toEqual({
      apiUrl: 'https://api.exemplo.com',
      useMocks: false,
    });
  });

  it('aceita "/" como mesma origem (proxy do Vite)', () => {
    expect(parseConfig({ VITE_API_URL: '/', VITE_USE_MOCKS: 'false' }).apiUrl).toBe('');
  });

  it('com mocks ligados, VITE_API_URL é opcional', () => {
    expect(parseConfig({ VITE_USE_MOCKS: 'true' })).toEqual({ apiUrl: '', useMocks: true });
  });

  it('sem mocks e sem VITE_API_URL falha com mensagem clara', () => {
    expect(() => parseConfig({})).toThrow(ConfigError);
    expect(() => parseConfig({ VITE_API_URL: '' })).toThrow(
      /VITE_API_URL: é obrigatória quando VITE_USE_MOCKS não é "true"/,
    );
  });

  it('recusa URL inválida e VITE_USE_MOCKS fora de true/false', () => {
    expect(() => parseConfig({ VITE_API_URL: 'api.exemplo.com' })).toThrow(/VITE_API_URL/);
    expect(() => parseConfig({ VITE_API_URL: '/', VITE_USE_MOCKS: 'sim' })).toThrow(
      /VITE_USE_MOCKS/,
    );
  });
});
