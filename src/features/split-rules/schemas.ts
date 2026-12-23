import { z } from '@/lib/zod';
import { t } from '@/i18n/pt-BR';
import { percentSum, type SplitMethodName } from '@/lib/split';
import type { SplitRule } from './types';

/**
 * Regras de divisão (FE-023). Dois níveis: os corpos da API (`POST`/`PATCH`, BE-041 e BE-043),
 * que os mocks (FE-007) usam para validar, e o formulário da tela, que espelha as validações de
 * negócio do backend para não mandar regra que ele recusaria.
 */

export const SPLIT_METHODS = [
  'income_proportional',
  'percent',
  'equal',
] as const satisfies readonly SplitMethodName[];

export const MAX_PARTICIPANTS = 10;

const name = z.string().trim().min(1, t('validation.ruleName')).max(60, t('validation.ruleName'));

const participantIn = z.strictObject({
  person_id: z.uuid(),
  percent: z.number().min(0).max(100).optional(),
  income_cents: z.number().int().min(0).optional(),
});
export type ParticipantIn = z.input<typeof participantIn>;

const participantsIn = z
  .array(participantIn)
  .min(1)
  .max(MAX_PARTICIPANTS)
  .refine((list) => new Set(list.map((p) => p.person_id)).size === list.length, {
    message: 'duplicate person',
  });

/** Corpo de `POST {ws}/split-rules` (BE-041). */
export const createSplitRuleSchema = z.strictObject({
  id: z.uuid().optional(),
  name,
  method: z.enum(SPLIT_METHODS),
  participants: participantsIn,
});
export type CreateSplitRuleBody = z.input<typeof createSplitRuleSchema>;

/** Corpo de `PATCH {ws}/split-rules/{id}` (BE-043). `archived: false` desarquiva. */
export const updateSplitRuleSchema = z.strictObject({
  name: name.optional(),
  method: z.enum(SPLIT_METHODS).optional(),
  participants: participantsIn.optional(),
  reapply_to_open_cycles: z.boolean().optional(),
  archived: z.literal(false).optional(),
});
export type UpdateSplitRuleBody = z.input<typeof updateSplitRuleSchema>;

/** Participante no formulário: o nome e o "eu" vêm junto, para mostrar e calcular a prévia. */
export interface ParticipantField {
  person_id: string;
  person_name: string;
  is_self: boolean;
  /** Percentual 0 a 100 (método `percent`). */
  percent: number | null;
  /** Renda em centavos (método `income_proportional`). */
  income_cents: number | null;
}

export interface SplitRuleFormValues {
  name: string;
  method: SplitMethodName;
  participants: ParticipantField[];
}

const percentFormat = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 4 });

/** `10` → `10%`, `2.5` → `2,5%`. */
export const formatPercentNumber = (value: number) => `${percentFormat.format(value)}%`;

/** Quanto falta ou sobra para 100%, ou `null` quando fecha (tolerância 0,0001, como o backend). */
export function percentGap(participants: ParticipantField[]): string | null {
  const diff = Math.round((100 - percentSum(participants)) * 10000) / 10000;
  if (Math.abs(diff) < 0.0001) return null;
  return diff > 0
    ? t('splitRules.validation.percentMissing', { value: formatPercentNumber(diff) })
    : t('splitRules.validation.percentOver', { value: formatPercentNumber(-diff) });
}

/**
 * Formulário: as validações de BE-041 (`percent_sum`, `percent_missing`, `income_missing`,
 * `income_zero`, `min_participants`, `self_required`) com texto da tela. Os problemas da lista
 * inteira ficam em `participants`; os de um participante, no campo dele.
 */
export const splitRuleFormSchema = z
  .object({
    name,
    method: z.enum(SPLIT_METHODS),
    participants: z
      .array(
        z.object({
          person_id: z.string(),
          person_name: z.string(),
          is_self: z.boolean(),
          percent: z
            .number()
            .min(0, t('validation.percent'))
            .max(100, t('validation.percent'))
            .nullable(),
          income_cents: z.number().int().min(0).nullable(),
        }),
      )
      .max(MAX_PARTICIPANTS, t('splitRules.validation.maxParticipants')),
  })
  .superRefine((v, ctx) => {
    const list = v.participants;
    const root = (message: string) =>
      ctx.addIssue({ code: 'custom', path: ['participants'], message });

    if (list.length === 0) {
      root(t('splitRules.validation.empty'));
      return;
    }
    if (v.method !== 'percent' && list.length < 2) {
      root(t('splitRules.validation.minParticipants'));
    }
    if (v.method !== 'percent' && !list.some((p) => p.is_self)) {
      root(t('splitRules.validation.selfRequired'));
    }
    if (v.method === 'percent') {
      let missing = false;
      list.forEach((p, i) => {
        if (p.percent === null) {
          missing = true;
          ctx.addIssue({
            code: 'custom',
            path: ['participants', i, 'percent'],
            message: t('splitRules.validation.percentRequired'),
          });
        }
      });
      const gap = percentGap(list);
      if (!missing && gap) root(gap);
    }
    if (v.method === 'income_proportional') {
      let missing = false;
      list.forEach((p, i) => {
        if (p.income_cents === null) {
          missing = true;
          ctx.addIssue({
            code: 'custom',
            path: ['participants', i, 'income_cents'],
            message: t('splitRules.validation.incomeRequired'),
          });
        }
      });
      const total = list.reduce((s, p) => s + (p.income_cents ?? 0), 0);
      if (!missing && total <= 0) root(t('splitRules.validation.incomeZero'));
    }
  });

const newParticipant = (
  { id, name }: { id: string; name: string },
  is_self: boolean,
): ParticipantField => ({
  person_id: id,
  person_name: name,
  is_self,
  percent: null,
  income_cents: null,
});

/** Valores iniciais: a regra a editar, ou uma nova com "eu" e quem mais vier em `others`. */
export function splitRuleFormDefaults(
  rule: SplitRule | null | undefined,
  self: { id: string; name: string } | null,
  others: { id: string; name: string }[] = [],
): SplitRuleFormValues {
  if (rule) {
    return {
      name: rule.name,
      method: rule.method,
      participants: rule.participants.map((p) => ({
        person_id: p.person_id,
        person_name: p.person_name,
        is_self: p.is_self,
        percent: p.percent,
        income_cents: p.income_cents,
      })),
    };
  }
  return {
    name: '',
    method: 'income_proportional',
    participants: [
      ...(self ? [newParticipant(self, true)] : []),
      ...others.map((p) => newParticipant(p, false)),
    ],
  };
}

/** Participantes do formulário → corpo da API, só com o campo que o método usa. */
export function toParticipantsIn(
  method: SplitMethodName,
  participants: ParticipantField[],
): ParticipantIn[] {
  return participants.map((p) => {
    const out: ParticipantIn = { person_id: p.person_id };
    if (method === 'percent') out.percent = p.percent ?? 0;
    if (method === 'income_proportional') out.income_cents = p.income_cents ?? 0;
    return out;
  });
}

const normalized = (method: SplitMethodName, participants: ParticipantField[]) =>
  JSON.stringify(
    toParticipantsIn(method, participants).sort((a, b) => a.person_id.localeCompare(b.person_id)),
  );

/**
 * A divisão mudou? Método, quem participa, rendas ou percentuais. Mudar só o nome não conta: é o
 * que decide se a caixa "atualizar também os ciclos abertos" aparece.
 */
export function divisionChanged(rule: SplitRule, v: SplitRuleFormValues): boolean {
  if (rule.method !== v.method) return true;
  return normalized(rule.method, rule.participants) !== normalized(v.method, v.participants);
}

/**
 * Corpo do `PATCH`: o nome, se mudou; se a divisão mudou, o método (quando mudou), a lista
 * inteira de participantes (substitui a anterior) e `reapply_to_open_cycles`. Vazio: nada a salvar.
 */
export function splitRuleChanges(
  rule: SplitRule,
  v: SplitRuleFormValues,
  reapply: boolean,
): UpdateSplitRuleBody {
  const body: UpdateSplitRuleBody = {};
  const nextName = v.name.trim();
  if (nextName !== rule.name) body.name = nextName;
  if (divisionChanged(rule, v)) {
    if (v.method !== rule.method) body.method = v.method;
    body.participants = toParticipantsIn(v.method, v.participants);
    body.reapply_to_open_cycles = reapply;
  }
  return body;
}
