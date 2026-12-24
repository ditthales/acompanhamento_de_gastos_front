import { readPreference, writePreference } from '@/lib/storage';
import { t } from '@/i18n/pt-BR';
import { formatMoney, roundHalfAwayFromZero } from '@/lib/money';
import { splitAmount, weightsFromRule } from '@/lib/split';
import type { SplitRule } from '../types';

/**
 * Estado do Editor de divisão (FE-052) e o que ele vira no corpo do lançamento. O editor guarda o
 * modo e as linhas; `toSplitBody` produz `{}`, `{ split_rule_id }` ou `{ shares }` na criação e,
 * na edição, "Só meu" como `{ split_rule_id: null, shares: [] }` (no `PATCH`, `{}` é "não mudou").
 */

export type SplitMode = 'mine' | 'rule' | 'manual';

export interface ManualRow {
  /** Chave estável da linha na tela. */
  key: string;
  person_id: string | null;
  person_name: string;
  unit: 'amount' | 'percent';
  /** Valor digitado, sempre positivo; o sinal vem do valor do lançamento (estorno divide igual). */
  amount_cents: number | null;
  /** 0 a 100, até 4 casas. */
  percent: number | null;
}

export interface SplitState {
  mode: SplitMode;
  ruleId: string | null;
  rows: ManualRow[];
  /** O usuário mexeu na divisão: a sugestão por categoria não sobrescreve mais. */
  touched: boolean;
}

export const MINE: SplitState = { mode: 'mine', ruleId: null, rows: [], touched: false };

export type SplitBody =
  | Record<string, never>
  | { split_rule_id: string | null; shares?: never[] }
  | { shares: { person_id: string; amount_cents: number }[] };

let rowSeq = 0;
export const newRow = (person: { id: string; name: string } | null = null): ManualRow => ({
  key: `row-${(rowSeq += 1)}`,
  person_id: person?.id ?? null,
  person_name: person?.name ?? '',
  unit: 'amount',
  amount_cents: null,
  percent: null,
});

/**
 * Estado a partir de um lançamento existente (edição). Num parcelamento ou recorrente, `totalCents`
 * deixa a parte que é o valor inteiro em 100%: se o valor mudar, continua tudo dessa pessoa.
 */
export function splitStateFrom(
  tx: {
    split_rule_id: string | null;
    shares: { person_id: string; person_name: string; amount_cents: number }[];
  },
  totalCents?: number,
): SplitState {
  if (tx.split_rule_id) return { ...MINE, mode: 'rule', ruleId: tx.split_rule_id, touched: true };
  if (tx.shares.length > 0) {
    return {
      ...MINE,
      mode: 'manual',
      touched: true,
      rows: tx.shares.map((s) => ({
        ...newRow({ id: s.person_id, name: s.person_name }),
        amount_cents: Math.abs(s.amount_cents),
        ...(s.amount_cents === totalCents && { unit: 'percent' as const, percent: 100 }),
      })),
    };
  }
  return { ...MINE, touched: true };
}

const sign = (amountCents: number) => (amountCents < 0 ? -1 : 1);

/** Centavos de uma linha manual, com o sinal do valor; % usa o arredondamento do backend. */
export function rowCents(row: ManualRow, amountCents: number): number | null {
  if (row.unit === 'percent') {
    if (row.percent === null) return null;
    const cents = roundHalfAwayFromZero({
      num: BigInt(Math.abs(amountCents)) * BigInt(Math.round(row.percent * 10000)),
      den: 1_000_000n,
    });
    return sign(amountCents) * Number(cents);
  }
  return row.amount_cents === null ? null : sign(amountCents) * row.amount_cents;
}

export interface PreviewPart {
  person_id: string;
  person_name: string;
  is_self: boolean;
  amount_cents: number;
}

/** Partes de cada um para a pré-visualização local. "Eu" é sempre o resto (a soma bate). */
export function localParts(
  state: SplitState,
  amountCents: number,
  rule: SplitRule | null,
  selfName: string,
): PreviewPart[] {
  if (state.mode === 'rule' && rule) {
    const { shares } = splitAmount(amountCents, weightsFromRule(rule.method, rule.participants));
    const parts = shares.map((s, i) => ({
      ...s,
      person_name: rule.participants[i]?.person_name ?? '',
    }));
    // "Eu" fora da regra ainda aparece, com 0 (ou o resto, se a regra não soma 100%).
    if (!parts.some((p) => p.is_self)) {
      const others = parts.reduce((s, p) => s + p.amount_cents, 0);
      parts.unshift({
        person_id: 'self',
        person_name: selfName,
        is_self: true,
        amount_cents: amountCents - others,
      });
    }
    return parts.sort((a, b) => Number(b.is_self) - Number(a.is_self));
  }
  if (state.mode === 'manual') {
    const others = state.rows
      .filter((r) => r.person_id !== null)
      .map((r) => ({
        person_id: r.person_id!,
        person_name: r.person_name,
        is_self: false,
        amount_cents: rowCents(r, amountCents) ?? 0,
      }));
    const mine = amountCents - others.reduce((s, p) => s + p.amount_cents, 0);
    return [
      { person_id: 'self', person_name: selfName, is_self: true, amount_cents: mine },
      ...others,
    ];
  }
  return [{ person_id: 'self', person_name: selfName, is_self: true, amount_cents: amountCents }];
}

export type SplitError = 'noRule' | 'incomplete' | 'duplicate' | 'exceeds';

/** Erro que impede salvar, ou `null`. Sem valor ainda, só confere o que não depende dele. */
export function splitError(state: SplitState, amountCents: number | null): SplitError | null {
  if (state.mode === 'rule') return state.ruleId ? null : 'noRule';
  if (state.mode !== 'manual') return null;
  const rows = state.rows;
  if (
    rows.some(
      (r) => r.person_id === null || (r.unit === 'percent' ? r.percent : r.amount_cents) === null,
    )
  ) {
    return 'incomplete';
  }
  const ids = rows.map((r) => r.person_id);
  if (new Set(ids).size !== ids.length) return 'duplicate';
  if (amountCents === null) return null;
  const sum = rows.reduce((s, r) => s + Math.abs(rowCents(r, amountCents) ?? 0), 0);
  return sum > Math.abs(amountCents) ? 'exceeds' : null;
}

/**
 * Quem está na divisão sem poder estar: numa despesa paga por outra pessoa, só "eu" e quem pagou
 * têm parte (`422 third_party_share`, BE-111). Devolve os nomes; vazio, está tudo certo.
 */
export function thirdParties(
  state: SplitState,
  rule: SplitRule | null,
  payerId: string | null,
): string[] {
  if (payerId === null) return [];
  if (state.mode === 'rule') {
    return (rule?.participants ?? [])
      .filter((p) => !p.is_self && p.person_id !== payerId)
      .map((p) => p.person_name);
  }
  if (state.mode !== 'manual') return [];
  return state.rows
    .filter((r) => r.person_id !== null && r.person_id !== payerId)
    .map((r) => r.person_name);
}

/** O pedaço do corpo do `POST`/`PATCH` com a divisão. */
export function toSplitBody(
  state: SplitState,
  amountCents: number,
  mode: 'create' | 'edit',
): SplitBody {
  const mine: SplitBody = mode === 'edit' ? { split_rule_id: null, shares: [] } : {};
  if (state.mode === 'rule' && state.ruleId) return { split_rule_id: state.ruleId };
  if (state.mode === 'manual') {
    const shares = state.rows
      .filter((r) => r.person_id !== null && rowCents(r, amountCents) !== null)
      .map((r) => ({ person_id: r.person_id!, amount_cents: rowCents(r, amountCents)! }))
      .filter((s) => s.amount_cents !== 0);
    if (shares.length > 0) return mode === 'edit' ? { split_rule_id: null, shares } : { shares };
  }
  return mine;
}

/**
 * A divisão no `PATCH` de um parcelamento ou recorrente (FE-128): só vai se mudou. `before` e `now`
 * são o estado e o valor de antes e de agora.
 */
export function splitChange(
  before: { state: SplitState; amountCents: number },
  now: { state: SplitState; amountCents: number },
): SplitBody {
  const body = toSplitBody(now.state, now.amountCents, 'edit');
  const old = toSplitBody(before.state, before.amountCents, 'edit');
  return JSON.stringify(body) === JSON.stringify(old) ? {} : body;
}

/** "Laís paga R$ 80,00, Mãe paga R$ 20,00": a divisão manual de um cadastro, por extenso. */
export const manualSharesText = (
  shares: readonly { person_name: string; amount_cents: number }[],
) =>
  shares
    .map((s) =>
      t('splitRules.manualShare', { name: s.person_name, amount: formatMoney(s.amount_cents) }),
    )
    .join(', ');

/** Preferência "última regra por categoria" (`gastos:split-by-category`; o logout apaga). */
const PREFERENCE = 'split-by-category';

export function suggestedRule(categoryId: string | null): string | null {
  if (!categoryId) return null;
  return readPreference<Record<string, string>>(PREFERENCE)?.[categoryId] ?? null;
}

/** Ao salvar um lançamento com regra, lembra a regra para a categoria. */
export function rememberRule(categoryId: string | null, state: SplitState): void {
  if (!categoryId || state.mode !== 'rule' || !state.ruleId) return;
  writePreference(PREFERENCE, {
    ...(readPreference<Record<string, string>>(PREFERENCE) ?? {}),
    [categoryId]: state.ruleId,
  });
}

/**
 * Ao escolher a categoria: a regra lembrada, se o usuário ainda não mexeu na divisão e a regra
 * continua ativa. Se ele já mexeu, nada muda.
 */
export function applySuggestion(
  state: SplitState,
  categoryId: string | null,
  rules: readonly SplitRule[],
): SplitState {
  if (state.touched) return state;
  const ruleId = suggestedRule(categoryId);
  if (ruleId && rules.some((r) => r.id === ruleId && r.archived_at === null)) {
    return { ...state, mode: 'rule', ruleId };
  }
  // A divisão ainda é a sugerida pela categoria anterior (ou a padrão): volta a "Só meu".
  return MINE;
}
