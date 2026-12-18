import { describe, expect, it } from 'vitest';
import { makeAccount } from '@/test/factories';
import {
  accountChanges,
  accountFormDefaults,
  accountFormSchema,
  createAccountSchema,
  toAccountFields,
} from '../schemas';

const parse = (v: Partial<ReturnType<typeof accountFormDefaults>>) =>
  accountFormSchema.safeParse({ ...accountFormDefaults(), name: 'PicPay', ...v });

describe('accountFormSchema', () => {
  it('cartão sem vencimento é inválido; conta corrente não precisa', () => {
    const card = parse({});
    expect(card.success).toBe(false);
    expect(card.error?.issues[0]?.path).toEqual(['due_day']);
    expect(parse({ kind: 'checking' }).success).toBe(true);
  });

  it('dias de 1 a 31, cor #RRGGBB e nome de 1 a 60', () => {
    expect(parse({ due_day: 32 }).success).toBe(false);
    expect(parse({ due_day: 10, closing_day: 0 }).success).toBe(false);
    expect(parse({ due_day: 10, color: 'laranja' }).success).toBe(false);
    expect(parse({ due_day: 10, name: '   ' }).success).toBe(false);
    expect(parse({ due_day: 10, name: 'x'.repeat(61) }).success).toBe(false);
    expect(parse({ due_day: 10, color: '#ff7a00' }).success).toBe(true);
  });
});

describe('toAccountFields e accountChanges', () => {
  it('campos que não valem para o tipo vão como null', () => {
    const data = accountFormSchema.parse({
      ...accountFormDefaults(makeAccount()),
      kind: 'checking',
    });
    expect(toAccountFields(data)).toMatchObject({
      kind: 'checking',
      closing_day: null,
      due_day: null,
      credit_limit_cents: null,
      color: '#FF7A00',
    });
    const loan = accountFormSchema.parse({ ...accountFormDefaults(makeAccount()), kind: 'loan' });
    expect(toAccountFields(loan)).toMatchObject({ due_day: 10, closing_day: null });
  });

  it('o corpo do PATCH tem só o que mudou', () => {
    const account = makeAccount({ color: '#ff7a00' });
    const same = accountFormSchema.parse(accountFormDefaults(account));
    expect(accountChanges(account, same)).toEqual({});
    const changed = accountFormSchema.parse({ ...accountFormDefaults(account), due_day: 15 });
    expect(accountChanges(account, changed)).toEqual({ due_day: 15 });
  });

  it('o corpo do POST passa no schema da API', () => {
    const data = accountFormSchema.parse({ ...accountFormDefaults(), name: 'Inter', due_day: 10 });
    expect(createAccountSchema.safeParse({ ...toAccountFields(data), sort_order: 1 }).success).toBe(
      true,
    );
  });
});
