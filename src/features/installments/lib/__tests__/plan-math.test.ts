import { describe, expect, it } from 'vitest';
import { planFormFromPlan, toPlanBody, toPlanChanges, type EditablePlan } from '../../schemas';
import {
  amountOf,
  amountsText,
  fromInstallment,
  planSummary,
  resolveTotal,
  splitTotal,
  sumOf,
} from '../plan-math';

const nbsp = (s: string) => s.replace(/\u00a0/g, ' ');

/** Os casos de `test/unit/installment-amounts.test.ts` do backend (BE-130). */
describe('splitTotal (FE-100)', () => {
  it('a primeira leva a diferença; divisão exata não tem primeira diferente', () => {
    expect(splitTotal(10000, 3)).toEqual({
      installment_amount_cents: 3333,
      first_installment_amount_cents: 3334,
    });
    expect(splitTotal(336751, 12)).toEqual({
      installment_amount_cents: 28062,
      first_installment_amount_cents: 28069,
    });
    expect(splitTotal(12000, 3)).toEqual({
      installment_amount_cents: 4000,
      first_installment_amount_cents: null,
    });
  });

  it('para qualquer total e quantidade, a soma é o total e toda parcela é positiva', () => {
    const wrong: string[] = [];
    for (let total = 1; total <= 2000; total++) {
      for (let count = 1; count <= Math.min(48, total); count++) {
        const plan = splitTotal(total, count)!;
        let sum = 0;
        for (let n = 1; n <= count; n++) sum += amountOf(plan, n);
        if (sum !== total || sumOf(plan, count) !== total || plan.installment_amount_cents < 1) {
          wrong.push(`${total} em ${count}x`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it('menos de 1 centavo por parcela não divide', () => {
    expect(splitTotal(47, 48)).toBeNull();
    expect(resolveTotal(47, 48, null)).toEqual({ ok: false, issue: 'total_too_small' });
  });
});

describe('resolveTotal, com a primeira informada', () => {
  it('as outras dividem o resto', () => {
    expect(resolveTotal(10000, 3, 4000)).toEqual({
      ok: true,
      amounts: { installment_amount_cents: 3000, first_installment_amount_cents: 4000 },
    });
  });

  it('resto que não divide: a sugestão da API', () => {
    expect(resolveTotal(10000, 4, 3000)).toMatchObject({
      issue: 'installments_do_not_match_total',
      suggestion: { first_installment_amount_cents: 3001, installment_amount_cents: 2333 },
    });
    expect(resolveTotal(100, 2, 100)).toMatchObject({
      suggestion: { first_installment_amount_cents: 99, installment_amount_cents: 1 },
    });
  });

  it('a sugestão sempre é aceita', () => {
    for (let total = 2; total <= 60; total++) {
      for (let count = 2; count <= Math.min(12, total); count++) {
        for (let first = 1; first <= total + 3; first++) {
          const r = resolveTotal(total, count, first);
          if (r.ok || r.issue === 'total_too_small') continue;
          const again = resolveTotal(total, count, r.suggestion.first_installment_amount_cents);
          expect(again.ok && sumOf(again.amounts, count)).toBe(total);
        }
      }
    }
  });

  it('com uma parcela só, a primeira é a única', () => {
    expect(resolveTotal(500, 1, 400)).toMatchObject({
      amounts: { installment_amount_cents: 500, first_installment_amount_cents: null },
    });
  });
});

describe('texto e resumo', () => {
  it('com e sem diferença', () => {
    expect(nbsp(amountsText(splitTotal(10000, 3)!, 3))).toBe('1ª de R$ 33,34 + 2 de R$ 33,33');
    expect(nbsp(amountsText(splitTotal(12000, 3)!, 3))).toBe('3x de R$ 40,00');
  });

  it('plano antigo, sem o campo novo: todas iguais', () => {
    const old = { installment_amount_cents: 28063 };
    expect(nbsp(amountsText(old, 12))).toBe('12x de R$ 280,63');
    expect(amountOf(old, 1)).toBe(28063);
  });

  it('o saldo depois da primeira soma só as outras', () => {
    const at = (current: number) =>
      planSummary({
        amounts: fromInstallment(3000, 3, 4000),
        count: 3,
        firstMonth: '2026-12-01',
        current,
        referenceMonth: '2026-12-01',
      }).outstandingCents;
    expect([at(1), at(2), at(3)]).toEqual([6000, 3000, 0]);
  });
});

describe('corpo do POST e do PATCH', () => {
  const plan: EditablePlan = {
    type: 'expense',
    description: 'Notebook',
    account_id: 'conta',
    counterparty_person_id: null,
    due_day: null,
    category_id: null,
    split_rule_id: null,
    shares: [],
    installment_amount_cents: 3333,
    first_installment_amount_cents: 3334,
    installments_count: 3,
    first_reference_month: '2026-12-01',
    total_amount_cents: 10000,
    purchase_date: null,
  };
  const context = { currentMonth: '2026-12-01', split: {} };
  const form = planFormFromPlan(plan, '2026-12-01');

  it('sem mexer nos valores, nada vai', () => {
    expect(toPlanChanges(form, plan, context)).toEqual({});
    expect(
      toPlanChanges(
        { ...form, amount_mode: 'total', amount_cents: 10000, first_different: false },
        plan,
        context,
      ),
    ).toEqual({});
  });

  it('mudar só a primeira leva a parcela junto; tirar a diferença manda só a parcela', () => {
    expect(toPlanChanges({ ...form, first_amount_cents: 5000 }, plan, context)).toEqual({
      installment_amount_cents: 3333,
      first_installment_amount_cents: 5000,
    });
    expect(toPlanChanges({ ...form, first_different: false }, plan, context)).toEqual({
      installment_amount_cents: 3333,
    });
  });

  it('plano antigo que não soma o total é corrigido ao escolher "Valor total"', () => {
    const old = { ...plan, first_installment_amount_cents: undefined };
    const byTotal = {
      ...planFormFromPlan(old, '2026-12-01'),
      amount_mode: 'total' as const,
      amount_cents: 10000,
    };
    expect(toPlanChanges(byTotal, old, context)).toEqual({ total_amount_cents: 10000 });
  });

  it('a primeira só vai quando está marcada e há mais de uma parcela', () => {
    const total = {
      ...form,
      amount_mode: 'total' as const,
      amount_cents: 10000,
      first_amount_cents: 4000,
    };
    expect(toPlanBody(total, context)).toMatchObject({
      total_amount_cents: 10000,
      first_installment_amount_cents: 4000,
    });
    expect(toPlanBody({ ...total, installments_count: '1' }, context)).not.toHaveProperty(
      'first_installment_amount_cents',
    );
  });
});
