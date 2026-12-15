import { describe, expect, it } from 'vitest';
import { evalMoneyExpression } from '../expression';

const cents = (text: string) => {
  const result = evalMoneyExpression(text);
  if (!result.ok) throw new Error(`esperava valor para ${JSON.stringify(text)}: ${result.error}`);
  return result.cents;
};
const error = (text: string) => {
  const result = evalMoneyExpression(text);
  if (result.ok) throw new Error(`esperava erro para ${JSON.stringify(text)}: ${result.cents}`);
  return result.error;
};

describe('evalMoneyExpression', () => {
  it('exemplos da especificação', () => {
    expect(cents('=3367,51/12')).toBe(28063);
    expect(cents('103-25,27')).toBe(7773);
    expect(cents('2*(10+5)')).toBe(3000);
    expect(error('1/0')).toBe('division_by_zero');
  });

  it('números com ponto decimal e milhar', () => {
    expect(cents('=3367.51/12')).toBe(28063);
    expect(cents('1.234+1')).toBe(123500);
    expect(cents('1.234,56*2')).toBe(246912);
    expect(error('1.23.4+1')).toBe('syntax');
  });

  it('espaços, = inicial e parênteses aninhados', () => {
    expect(cents(' = 10 + 5 ')).toBe(1500);
    expect(cents('((1+2)*(3+(4/2)))')).toBe(1500);
    expect(cents('2 * ( 10 + 5 ) / 3')).toBe(1000);
  });

  it('precedência e associatividade à esquerda', () => {
    expect(cents('2+3*4')).toBe(1400);
    expect(cents('10-4-3')).toBe(300);
    expect(cents('100/10/2')).toBe(500);
  });

  it('negativo e sinais unários', () => {
    expect(cents('-50')).toBe(-5000);
    expect(cents('=-50')).toBe(-5000);
    expect(cents('-(10+5)')).toBe(-1500);
    expect(cents('10*-2')).toBe(-2000);
    expect(cents('--5')).toBe(500);
    expect(cents('+5')).toBe(500);
    expect(cents('-2*3')).toBe(-600);
    expect(cents('10/-4')).toBe(-250);
  });

  it('arredonda só no final, meio para longe do zero', () => {
    expect(cents('0,005')).toBe(1);
    expect(cents('-0,005')).toBe(-1);
    expect(cents('100/3')).toBe(3333);
    expect(cents('100/3*3')).toBe(10000);
    expect(cents('0,1+0,2')).toBe(30);
    expect(cents('-0,001')).toBe(0);
    expect(Object.is(cents('-0,001'), -0)).toBe(false);
  });

  it('entrada inválida devolve erro, não NaN', () => {
    expect(error('2++')).toBe('syntax');
    expect(error('(')).toBe('syntax');
    expect(error(')')).toBe('syntax');
    expect(error('(1+2))')).toBe('syntax');
    expect(error('()')).toBe('syntax');
    expect(error('2 3')).toBe('syntax');
    expect(error('2(3)')).toBe('syntax');
    expect(error('*2')).toBe('syntax');
    expect(error('2*/3')).toBe('syntax');
    expect(error('abc')).toBe('syntax');
    expect(error('2^3')).toBe('syntax');
    expect(error('1,2,3')).toBe('syntax');
    expect(error('1/(2-2)')).toBe('division_by_zero');
  });

  it('vazio e longo', () => {
    expect(error('')).toBe('empty');
    expect(error('=')).toBe('empty');
    expect(error(' =  ')).toBe('empty');
    expect(error('1+'.repeat(100) + '1')).toBe('too_long');
    expect(cents('1+'.repeat(99) + '1')).toBe(10000);
  });
});
