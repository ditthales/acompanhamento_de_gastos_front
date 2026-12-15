import { t } from '@/i18n/pt-BR';

/**
 * Dinheiro em centavos (inteiros) do começo ao fim; texto só na borda (FE-005).
 * Nenhum componente formata ou lê dinheiro por conta própria: tudo passa por aqui.
 */

export type MoneyError = 'empty' | 'syntax' | 'division_by_zero' | 'too_long';

/** Resultado de leitura de valor: centavos ou um erro tipado. Nunca `NaN`. */
export type MoneyResult = { ok: true; cents: number } | { ok: false; error: MoneyError };

/** Limite de tamanho do texto digitado (valor ou expressão). */
export const MONEY_TEXT_MAX_LENGTH = 200;

const currency = {
  auto: new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }),
  always: new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    signDisplay: 'exceptZero',
  }),
};

/**
 * Centavos → `R$ 1.234,56`. `sign: 'always'` mostra `+R$` nos positivos (zero fica sem sinal).
 * O `Intl` separa `R$` do número com espaço não separável (`\u00a0`).
 */
export function formatMoney(cents: number, { sign = 'auto' }: { sign?: 'auto' | 'always' } = {}) {
  // `|| 0` troca `-0` por `0`, para não sair `-R$ 0,00`.
  return currency[sign].format(cents / 100 || 0);
}

const plainNumber = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Centavos → `1.234,56`, sem `R$`: o texto que um campo de valor mostra para ser editado (e que
 * `parseMoney`/`evalMoneyExpression` leem de volta).
 */
export function formatMoneyInput(cents: number): string {
  return plainNumber.format(cents / 100 || 0);
}

const percentFormat = new Intl.NumberFormat('pt-BR', {
  style: 'percent',
  maximumFractionDigits: 1,
});

/** Fração → `23,1%` (até uma casa decimal). */
export function percent(value: number): string {
  return percentFormat.format(value || 0);
}

/** Fração exata: `num / den`, com `den > 0`. */
export type Fraction = { num: bigint; den: bigint };

/** Arredonda uma fração ao inteiro, meio para longe do zero (igual ao backend, BE-045). */
export function roundHalfAwayFromZero({ num, den }: Fraction): bigint {
  const negative = num < 0n;
  const abs = negative ? -num : num;
  let q = abs / den;
  if ((abs % den) * 2n >= den) q += 1n;
  return negative ? -q : q;
}

/** Reais em fração exata → centavos inteiros, meio para longe do zero. */
export function fractionToCents(value: Fraction): number {
  return Number(roundHalfAwayFromZero({ num: value.num * 100n, den: value.den }));
}

const THOUSANDS_GROUPS = /^[1-9]\d{0,2}(\.\d{3})+$/;

/**
 * Lê um número sem sinal no formato pt-BR ou com ponto decimal, como fração exata de reais.
 * Devolve `null` se o texto não for um número válido.
 *
 * Regra do ponto: com vírgula, todo ponto é milhar (`1.234,56`). Sem vírgula, ponto seguido de
 * exatamente 3 dígitos é milhar (`1.234`, `1.234.567`) e ponto seguido de 1 ou 2 dígitos é decimal
 * (`3367.51`, `12.5`). Qualquer outro ponto (`1.23.4`, `1.2345`) é inválido.
 */
export function parseDecimal(text: string): Fraction | null {
  let intPart: string;
  let fracPart = '';

  const commaParts = text.split(',');
  if (commaParts.length > 2) return null;
  if (commaParts.length === 2) {
    [intPart, fracPart] = commaParts as [string, string];
    if (!/^\d+$/.test(fracPart)) return null;
    if (intPart.includes('.')) {
      if (!THOUSANDS_GROUPS.test(intPart)) return null;
      intPart = intPart.replaceAll('.', '');
    } else if (!/^\d*$/.test(intPart)) {
      return null;
    }
  } else if (/^\d+$/.test(text)) {
    intPart = text;
  } else if (THOUSANDS_GROUPS.test(text)) {
    intPart = text.replaceAll('.', '');
  } else {
    const match = /^(\d*)\.(\d{1,2})$/.exec(text);
    if (!match) return null;
    intPart = match[1]!;
    fracPart = match[2]!;
  }

  if (intPart === '' && fracPart === '') return null;
  return {
    num: BigInt((intPart || '0') + fracPart),
    den: 10n ** BigInt(fracPart.length),
  };
}

/**
 * Texto pt-BR → centavos. Aceita `1.234,56`, `1234,56`, `1234.56`, `1.234`, `R$ 12,50` e sinal
 * de menos na frente. Mais de duas casas arredonda ao centavo (meio para longe do zero).
 */
export function parseMoney(text: string): MoneyResult {
  if (text.length > MONEY_TEXT_MAX_LENGTH) return { ok: false, error: 'too_long' };
  let s = text.replace(/\s/g, '');
  if (s === '') return { ok: false, error: 'empty' };

  let negative = false;
  if (s.startsWith('-')) {
    negative = true;
    s = s.slice(1);
  }
  if (s.startsWith('R$')) s = s.slice(2);

  const value = parseDecimal(s);
  if (!value) return { ok: false, error: 'syntax' };
  const cents = fractionToCents(value);
  return { ok: true, cents: negative ? -cents || 0 : cents };
}

/** Mensagem para mostrar ao usuário quando a leitura do valor falha. */
export function moneyErrorMessage(error: MoneyError): string {
  return t(`money.errors.${error}`);
}
