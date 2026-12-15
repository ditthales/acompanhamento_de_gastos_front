import {
  MONEY_TEXT_MAX_LENGTH,
  fractionToCents,
  parseDecimal,
  type Fraction,
  type MoneyResult,
} from './money';

/**
 * Expressão de valor, como na célula da planilha (`=3367,51/12`): `+ - * / ( )`, números pt-BR
 * ou com ponto, menos e mais unários, espaços e `=` inicial opcional. Sem `eval`: tokenizador,
 * shunting-yard para notação polonesa reversa e avaliação com frações exatas em `BigInt`. O
 * resultado só é arredondado ao centavo no final (meio para longe do zero).
 */

type BinaryOp = '+' | '-' | '*' | '/';
type Token =
  | { type: 'number'; value: Fraction }
  | { type: 'op'; op: BinaryOp | 'neg' | 'pos' }
  | { type: 'paren'; open: boolean };

type Operator = BinaryOp | 'neg' | 'pos';

const PRECEDENCE: Record<Operator, number> = { '+': 1, '-': 1, '*': 2, '/': 2, neg: 3, pos: 3 };
const isUnary = (op: Operator) => op === 'neg' || op === 'pos';

class ExpressionError extends Error {
  constructor(readonly code: 'syntax' | 'division_by_zero') {
    super(code);
  }
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[\d.,]/.test(ch)) {
      let j = i;
      while (j < text.length && /[\d.,]/.test(text[j]!)) j++;
      const value = parseDecimal(text.slice(i, j));
      if (!value) throw new ExpressionError('syntax');
      tokens.push({ type: 'number', value });
      i = j;
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ type: 'paren', open: ch === '(' });
    } else if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      // Sinal é unário no começo, depois de outro operador ou depois de `(`.
      const prev = tokens.at(-1);
      const unary = !prev || prev.type === 'op' || (prev.type === 'paren' && prev.open);
      if (unary) {
        if (ch === '*' || ch === '/') throw new ExpressionError('syntax');
        tokens.push({ type: 'op', op: ch === '-' ? 'neg' : 'pos' });
      } else {
        tokens.push({ type: 'op', op: ch });
      }
    } else {
      throw new ExpressionError('syntax');
    }
    i++;
  }
  return tokens;
}

function toRpn(tokens: Token[]): Token[] {
  const output: Token[] = [];
  const stack: Token[] = [];
  for (const token of tokens) {
    if (token.type === 'number') {
      output.push(token);
    } else if (token.type === 'op') {
      const op = token.op;
      // Unários são associativos à direita: não desempilham ninguém.
      while (!isUnary(op)) {
        const top = stack.at(-1);
        if (top?.type !== 'op' || PRECEDENCE[top.op] < PRECEDENCE[op]) break;
        output.push(stack.pop()!);
      }
      stack.push(token);
    } else if (token.open) {
      stack.push(token);
    } else {
      for (;;) {
        const top = stack.pop();
        if (!top) throw new ExpressionError('syntax');
        if (top.type === 'paren') break;
        output.push(top);
      }
    }
  }
  while (stack.length) {
    const top = stack.pop()!;
    if (top.type === 'paren') throw new ExpressionError('syntax');
    output.push(top);
  }
  return output;
}

function normalize({ num, den }: Fraction): Fraction {
  const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? a : gcd(b, a % b));
  const g = gcd(num < 0n ? -num : num, den);
  return g > 1n ? { num: num / g, den: den / g } : { num, den };
}

function apply(op: BinaryOp, a: Fraction, b: Fraction): Fraction {
  switch (op) {
    case '+':
      return normalize({ num: a.num * b.den + b.num * a.den, den: a.den * b.den });
    case '-':
      return normalize({ num: a.num * b.den - b.num * a.den, den: a.den * b.den });
    case '*':
      return normalize({ num: a.num * b.num, den: a.den * b.den });
    case '/': {
      if (b.num === 0n) throw new ExpressionError('division_by_zero');
      const sign = b.num < 0n ? -1n : 1n;
      return normalize({ num: a.num * b.den * sign, den: a.den * b.num * sign });
    }
  }
}

function evaluate(rpn: Token[]): Fraction {
  const stack: Fraction[] = [];
  for (const token of rpn) {
    if (token.type === 'number') {
      stack.push(token.value);
    } else if (token.type === 'op') {
      if (isUnary(token.op)) {
        const a = stack.pop();
        if (!a) throw new ExpressionError('syntax');
        stack.push(token.op === 'neg' ? { num: -a.num, den: a.den } : a);
      } else {
        const b = stack.pop();
        const a = stack.pop();
        if (!a || !b) throw new ExpressionError('syntax');
        stack.push(apply(token.op, a, b));
      }
    }
  }
  if (stack.length !== 1) throw new ExpressionError('syntax');
  return stack[0]!;
}

/** `"=3367,51/12"` → `{ ok: true, cents: 28063 }`; `"1/0"` → `{ ok: false, error: 'division_by_zero' }`. */
export function evalMoneyExpression(text: string): MoneyResult {
  if (text.length > MONEY_TEXT_MAX_LENGTH) return { ok: false, error: 'too_long' };
  let s = text.trim();
  if (s.startsWith('=')) s = s.slice(1);
  if (s.trim() === '') return { ok: false, error: 'empty' };

  try {
    const cents = fractionToCents(evaluate(toRpn(tokenize(s))));
    return { ok: true, cents: cents || 0 };
  } catch (error) {
    if (error instanceof ExpressionError) return { ok: false, error: error.code };
    /* v8 ignore next -- só erros inesperados (bug), nunca entrada do usuário */
    throw error;
  }
}
