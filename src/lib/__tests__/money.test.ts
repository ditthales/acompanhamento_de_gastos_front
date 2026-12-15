import { describe, expect, it } from 'vitest';
import {
  formatMoney,
  formatMoneyInput,
  moneyErrorMessage,
  parseDecimal,
  parseMoney,
  percent,
  roundHalfAwayFromZero,
} from '../money';

/** O `Intl` pt-BR usa espaço não separável entre `R$` e o número. */
const plain = (text: string) => text.replace(/\s/g, ' ');

describe('formatMoneyInput', () => {
  it('formata sem R$, no formato que a leitura aceita de volta', () => {
    expect(formatMoneyInput(123456)).toBe('1.234,56');
    expect(formatMoneyInput(-3333)).toBe('-33,33');
    expect(formatMoneyInput(-0)).toBe('0,00');
    expect(parseMoney(formatMoneyInput(123456789))).toEqual({ ok: true, cents: 123456789 });
  });
});

describe('formatMoney', () => {
  it('formata centavos em reais', () => {
    expect(plain(formatMoney(123456))).toBe('R$ 1.234,56');
    expect(plain(formatMoney(-35000))).toBe('-R$ 350,00');
    expect(plain(formatMoney(5))).toBe('R$ 0,05');
    expect(plain(formatMoney(123456700))).toBe('R$ 1.234.567,00');
  });

  it('zero nunca sai com sinal', () => {
    expect(plain(formatMoney(0))).toBe('R$ 0,00');
    expect(plain(formatMoney(-0))).toBe('R$ 0,00');
    expect(plain(formatMoney(-0, { sign: 'always' }))).toBe('R$ 0,00');
  });

  it('sign: always mostra + nos positivos', () => {
    expect(plain(formatMoney(123456, { sign: 'always' }))).toBe('+R$ 1.234,56');
    expect(plain(formatMoney(-35000, { sign: 'always' }))).toBe('-R$ 350,00');
  });
});

describe('percent', () => {
  it('fração em porcentagem com até uma casa', () => {
    expect(percent(0.231)).toBe('23,1%');
    expect(percent(0.25)).toBe('25%');
    expect(percent(1)).toBe('100%');
    expect(percent(0.12345)).toBe('12,3%');
    expect(percent(-0)).toBe('0%');
  });
});

describe('roundHalfAwayFromZero', () => {
  it('meio vai para longe do zero, nos dois sinais', () => {
    expect(roundHalfAwayFromZero({ num: 5n, den: 10n })).toBe(1n);
    expect(roundHalfAwayFromZero({ num: -5n, den: 10n })).toBe(-1n);
    expect(roundHalfAwayFromZero({ num: 4n, den: 10n })).toBe(0n);
    expect(roundHalfAwayFromZero({ num: -4n, den: 10n })).toBe(0n);
    expect(roundHalfAwayFromZero({ num: 15n, den: 10n })).toBe(2n);
    expect(roundHalfAwayFromZero({ num: -25n, den: 10n })).toBe(-3n);
  });
});

describe('parseMoney', () => {
  const cents = (text: string) => {
    const result = parseMoney(text);
    if (!result.ok) throw new Error(`esperava valor para ${JSON.stringify(text)}: ${result.error}`);
    return result.cents;
  };

  it('exemplos da especificação', () => {
    expect(cents('1.234,56')).toBe(123456);
    expect(cents('12,5')).toBe(1250);
    expect(parseMoney('abc')).toEqual({ ok: false, error: 'syntax' });
  });

  it('regra do ponto: 3 dígitos é milhar, 1 ou 2 é decimal', () => {
    expect(cents('1.234')).toBe(123400);
    expect(cents('3367.51')).toBe(336751);
    expect(cents('12.5')).toBe(1250);
    expect(cents('1.234.567')).toBe(123456700);
    expect(parseMoney('1.23.4')).toEqual({ ok: false, error: 'syntax' });
    expect(parseMoney('1.2345')).toEqual({ ok: false, error: 'syntax' });
    expect(parseMoney('1234.567')).toEqual({ ok: false, error: 'syntax' });
    expect(parseMoney('0.005')).toEqual({ ok: false, error: 'syntax' });
  });

  it('com vírgula, todo ponto é milhar', () => {
    expect(cents('1.234.567,89')).toBe(123456789);
    expect(cents('1234,56')).toBe(123456);
    expect(parseMoney('12.34,56')).toEqual({ ok: false, error: 'syntax' });
    expect(parseMoney('1,234,56')).toEqual({ ok: false, error: 'syntax' });
    expect(parseMoney('1,')).toEqual({ ok: false, error: 'syntax' });
  });

  it('arredonda ao centavo, meio para longe do zero', () => {
    expect(cents('0,005')).toBe(1);
    expect(cents('-0,005')).toBe(-1);
    expect(cents('0,004')).toBe(0);
    expect(cents('-0,004')).toBe(0);
    expect(Object.is(cents('-0,004'), -0)).toBe(false);
  });

  it('aceita sinal, R$, espaços e parte inteira vazia', () => {
    expect(cents('-350')).toBe(-35000);
    expect(cents('R$ 1.234,56')).toBe(123456);
    expect(cents('-R$ 350,00')).toBe(-35000);
    expect(cents(' 12 ')).toBe(1200);
    expect(cents(',5')).toBe(50);
    expect(cents('.5')).toBe(50);
  });

  it('vazio, longo e só separador são erro', () => {
    expect(parseMoney('')).toEqual({ ok: false, error: 'empty' });
    expect(parseMoney('   ')).toEqual({ ok: false, error: 'empty' });
    expect(parseMoney('1'.repeat(201))).toEqual({ ok: false, error: 'too_long' });
    expect(parseMoney(',')).toEqual({ ok: false, error: 'syntax' });
    expect(parseMoney('-')).toEqual({ ok: false, error: 'syntax' });
  });

  it('parseDecimal devolve fração exata', () => {
    expect(parseDecimal('3367,51')).toEqual({ num: 336751n, den: 100n });
    expect(parseDecimal('1.234')).toEqual({ num: 1234n, den: 1n });
    expect(parseDecimal('x')).toBeNull();
    expect(parseDecimal('1a,5')).toBeNull();
  });
});

describe('moneyErrorMessage', () => {
  it('tem mensagem para cada erro', () => {
    expect(moneyErrorMessage('syntax')).toBe('Valor ou expressão inválida.');
    expect(moneyErrorMessage('division_by_zero')).toBe('Divisão por zero.');
    expect(moneyErrorMessage('empty')).toBe('Informe um valor.');
    expect(moneyErrorMessage('too_long')).toMatch(/200/);
  });
});
