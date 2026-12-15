import { describe, expect, it } from 'vitest';
import { safeNext, signInPath } from '../next';

describe('safeNext', () => {
  it.each(['/', '/ciclos', '/ciclos/1/lancamentos?conta=a#x'])('aceita caminho interno %s', (p) => {
    expect(safeNext(p)).toBe(p);
  });

  it.each([
    null,
    '',
    'ciclos',
    'https://site-malicioso.com',
    '//site-malicioso.com',
    '/\\site-malicioso.com',
    '/\t/site-malicioso.com',
    'javascript:alert(1)',
  ])('recusa %s', (p) => {
    expect(safeNext(p)).toBeNull();
  });
});

describe('signInPath', () => {
  it('codifica a rota com a busca', () => {
    expect(signInPath('/ciclos?x=1')).toBe('/entrar?next=%2Fciclos%3Fx%3D1');
  });

  it('não põe next para a raiz', () => {
    expect(signInPath('/')).toBe('/entrar');
  });
});
