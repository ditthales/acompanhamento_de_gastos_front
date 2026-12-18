import { roundHalfAwayFromZero, type Fraction } from './money';

/**
 * Divisão de um valor por uma regra (FE-023): cópia do algoritmo do backend (BE-045,
 * `lib/money.ts` → `splitAmount` e `weightsFromRule`). O servidor é quem grava as partes; aqui é
 * só a pré-visualização do formulário, que precisa bater ao centavo com o que ele vai gravar.
 */

export type SplitMethodName = 'income_proportional' | 'percent' | 'equal';

/** Participante como o cálculo precisa: quem é, se é "eu" e o dado do método. */
export interface SplitInput {
  person_id: string;
  is_self: boolean;
  percent?: number | null;
  income_cents?: number | null;
}

/** Peso de cada pessoa como fração exata (`num / den`). */
export interface Weight extends Fraction {
  person_id: string;
  is_self: boolean;
}

/** `percent` tem até 4 casas (`numeric(7,4)`): 33,3333% = 333333 / 1_000_000. */
const PERCENT_DEN = 1_000_000n;

/**
 * Pesos segundo o método: `percent` → `round(percent × 10000) / 1_000_000`; `equal` → `1 / n`;
 * `income_proportional` → `income_cents / Σ income_cents`. Renda total 0 dá peso 0 a todos (o
 * valor fica com "eu"), como no backend.
 */
export function weightsFromRule(method: SplitMethodName, participants: SplitInput[]): Weight[] {
  const base = (p: SplitInput) => ({ person_id: p.person_id, is_self: p.is_self });
  switch (method) {
    case 'percent':
      return participants.map((p) => ({
        ...base(p),
        num: BigInt(Math.round((p.percent ?? 0) * 10000)),
        den: PERCENT_DEN,
      }));
    case 'equal': {
      const n = BigInt(Math.max(participants.length, 1));
      return participants.map((p) => ({ ...base(p), num: 1n, den: n }));
    }
    case 'income_proportional': {
      const total = participants.reduce((s, p) => s + BigInt(p.income_cents ?? 0), 0n);
      return participants.map((p) => ({
        ...base(p),
        num: total === 0n ? 0n : BigInt(p.income_cents ?? 0),
        den: total === 0n ? 1n : total,
      }));
    }
  }
}

export interface Share {
  person_id: string;
  is_self: boolean;
  amount_cents: number;
}

export interface SplitResult {
  /** Uma parte por participante, na ordem recebida (inclusive as de 0). */
  shares: Share[];
  /** Parte de "eu": o valor menos as partes dos outros (0 se "eu" não participa, com soma 100%). */
  my_amount_cents: number;
}

/**
 * Parte de cada pessoa em `amountCents`. Para quem não é "eu": `amount × peso`, arredondado meio
 * para longe do zero (vale igual para estorno negativo). "Eu" fica com o resto, então a soma
 * bate sempre ao centavo e a diferença de arredondamento fica com "eu".
 */
export function splitAmount(amountCents: number, weights: Weight[]): SplitResult {
  if (!Number.isSafeInteger(amountCents)) throw new RangeError('amountCents must be an integer');
  const amount = BigInt(amountCents);
  const others = new Map<string, bigint>();
  for (const w of weights) {
    if (w.is_self) continue;
    others.set(w.person_id, roundHalfAwayFromZero({ num: amount * w.num, den: w.den }));
  }
  let mine = amount;
  for (const v of others.values()) mine -= v;
  const my_amount_cents = Number(mine) || 0;
  return {
    shares: weights.map((w) => ({
      person_id: w.person_id,
      is_self: w.is_self,
      amount_cents: w.is_self ? my_amount_cents : Number(others.get(w.person_id) ?? 0n) || 0,
    })),
    my_amount_cents,
  };
}

/** Proporção de cada pessoa (0 a 1), arredondada a 6 casas, como o `ratio` do backend. */
export function ratiosOf(method: SplitMethodName, participants: SplitInput[]): number[] {
  return weightsFromRule(method, participants).map((w) =>
    w.den === 0n ? 0 : Math.round((Number(w.num) / Number(w.den)) * 1e6) / 1e6,
  );
}

/** Soma dos percentuais com 4 casas, sem erro de ponto flutuante (`33,3333 × 3 = 99,9999`). */
export function percentSum(participants: SplitInput[]): number {
  const total = participants.reduce((s, p) => s + Math.round((p.percent ?? 0) * 10000), 0);
  return total / 10000;
}
