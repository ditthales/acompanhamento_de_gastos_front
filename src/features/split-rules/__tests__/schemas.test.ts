import { describe, expect, it } from 'vitest';
import { makeSplitRule } from '@/test/factories';
import {
  divisionChanged,
  splitRuleChanges,
  splitRuleFormSchema,
  toParticipantsIn,
  type ParticipantField,
  type SplitRuleFormValues,
} from '../schemas';

const p = (id: string, extra: Partial<ParticipantField> = {}): ParticipantField => ({
  person_id: id,
  person_name: id,
  is_self: id === 'eu',
  percent: null,
  income_cents: null,
  ...extra,
});

const messages = (v: SplitRuleFormValues) => {
  const r = splitRuleFormSchema.safeParse(v);
  return r.success ? [] : r.error.issues.map((i) => i.message);
};

describe('splitRuleFormSchema (espelha BE-041)', () => {
  it('percentual 70 + 20 mostra "faltam 10%" e não passa', () => {
    expect(
      messages({
        name: 'Casal',
        method: 'percent',
        participants: [p('eu', { percent: 70 }), p('P', { percent: 20 })],
      }),
    ).toEqual(['Faltam 10% para fechar 100%.']);
  });

  it('percentual acima de 100 diz quanto sobra', () => {
    expect(
      messages({
        name: 'Casal',
        method: 'percent',
        participants: [p('eu', { percent: 70 }), p('P', { percent: 32.5 })],
      }),
    ).toEqual(['Sobram 2,5%: a soma passa de 100%.']);
  });

  it('método Igual com 1 participante não passa', () => {
    expect(messages({ name: 'Só eu', method: 'equal', participants: [p('eu')] })).toContain(
      'Este método precisa de ao menos 2 participantes.',
    );
  });

  it('proporcional à renda pede a renda de cada um e soma > 0', () => {
    expect(
      messages({ name: 'X', method: 'income_proportional', participants: [p('eu'), p('P')] }),
    ).toEqual(['Informe a renda.', 'Informe a renda.']);
    expect(
      messages({
        name: 'X',
        method: 'income_proportional',
        participants: [p('eu', { income_cents: 0 }), p('P', { income_cents: 0 })],
      }),
    ).toEqual(['A soma das rendas precisa ser maior que zero.']);
  });

  it('"eu" é obrigatório, menos no Percentual (100% Mãe)', () => {
    expect(messages({ name: 'X', method: 'equal', participants: [p('A'), p('B')] })).toContain(
      'Você precisa participar desta regra. Só no método Percentual dá para ficar de fora.',
    );
    expect(
      messages({ name: '100% Mãe', method: 'percent', participants: [p('M', { percent: 100 })] }),
    ).toEqual([]);
  });
});

describe('corpo do PATCH', () => {
  const rule = makeSplitRule();
  const base: SplitRuleFormValues = {
    name: rule.name,
    method: rule.method,
    participants: rule.participants.map((x) => ({ ...x })),
  };

  it('mudar só o nome não conta como mudar a divisão', () => {
    const v = { ...base, name: 'Casal 2027' };
    expect(divisionChanged(rule, v)).toBe(false);
    expect(splitRuleChanges(rule, v, true)).toEqual({ name: 'Casal 2027' });
  });

  it('mudar a renda manda a lista inteira e o reapply', () => {
    const v = {
      ...base,
      participants: base.participants.map((x) => (x.is_self ? { ...x, income_cents: 1200000 } : x)),
    };
    expect(divisionChanged(rule, v)).toBe(true);
    expect(splitRuleChanges(rule, v, true)).toEqual({
      participants: [
        { person_id: rule.participants[0]!.person_id, income_cents: 1200000 },
        { person_id: rule.participants[1]!.person_id, income_cents: 600000 },
      ],
      reapply_to_open_cycles: true,
    });
  });

  it('trocar o método limpa o campo que não serve mais', () => {
    expect(toParticipantsIn('equal', [p('eu', { income_cents: 10, percent: 5 })])).toEqual([
      { person_id: 'eu' },
    ]);
    const v: SplitRuleFormValues = { ...base, method: 'equal' };
    expect(splitRuleChanges(rule, v, false)).toMatchObject({
      method: 'equal',
      reapply_to_open_cycles: false,
    });
  });
});
