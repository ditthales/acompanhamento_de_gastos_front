import {
  planFormDefaults,
  planFormSchema,
  type PlanFormValues,
} from '@/features/installments/schemas';
import { z } from '@/lib/zod';
import { t } from '@/i18n/pt-BR';
import type { Account, AccountKind } from './types';

/**
 * Contas e cartões (FE-020). Dois níveis: os corpos da API (`POST`/`PATCH`, BE-031 e BE-033), que
 * os mocks (FE-007) usam para validar, e o formulário da tela, que vira um desses corpos.
 */

export const ACCOUNT_KINDS = [
  'credit_card',
  'checking',
  'cash',
  'loan',
  'other',
] as const satisfies readonly AccountKind[];

/** Cores sugeridas no campo Cor: as dos blocos da planilha e mais algumas. */
export const ACCOUNT_SWATCHES = [
  '#FF7A00',
  '#820AD1',
  '#11C76F',
  '#EC0000',
  '#4A86E8',
  '#00A868',
  '#FFC800',
  '#E91E63',
  '#00838F',
  '#5D4037',
  '#546E7A',
  '#212529',
];

const HEX = /^#[0-9a-fA-F]{6}$/;

const day = z
  .number(t('validation.day'))
  .int(t('validation.day'))
  .min(1, t('validation.day'))
  .max(31, t('validation.day'));

const fields = {
  name: z.string().trim().min(1, t('validation.accountName')).max(60, t('validation.accountName')),
  kind: z.enum(ACCOUNT_KINDS),
  institution: z.string().max(80, t('validation.institution')).nullable().optional(),
  closing_day: day.nullable().optional(),
  due_day: day.nullable().optional(),
  credit_limit_cents: z.number().int().min(0).nullable().optional(),
  color: z.string().regex(HEX, t('validation.color')).nullable().optional(),
  sort_order: z.number().int().optional(),
};

/** Corpo de `POST {ws}/accounts` (BE-031). Cartão exige `due_day`. */
export const createAccountSchema = z
  .strictObject({ id: z.uuid().optional(), ...fields })
  .refine((a) => a.kind !== 'credit_card' || a.due_day != null, {
    path: ['due_day'],
    message: t('validation.dueDayCard'),
  });
export type CreateAccountBody = z.infer<typeof createAccountSchema>;

/**
 * Corpo de `PATCH {ws}/accounts/{id}` (BE-033): tudo opcional; `archived: false` desarquiva. O
 * `due_day` do cartão é conferido no resultado (conta atual + mudanças), pelo servidor.
 */
export const updateAccountSchema = z.strictObject({
  ...fields,
  name: fields.name.optional(),
  kind: fields.kind.optional(),
  archived: z.literal(false).optional(),
});
export type UpdateAccountBody = z.infer<typeof updateAccountSchema>;

/** Campos de cartão: fechamento e limite. */
export const hasCardFields = (kind: AccountKind) => kind === 'credit_card';
/** Vencimento: cartão (obrigatório) e empréstimo (vencimento das parcelas, BE-087). */
export const hasDueDay = (kind: AccountKind) => kind === 'credit_card' || kind === 'loan';

/** Dia vindo do `NumberInput` do Mantine: número, ou `''` quando vazio. */
const dayField = z.union([z.literal(''), day]);

/** Parcelas do empréstimo no formulário da conta (FE-124). */
const loanFields = z.object({
  /** "Informar as parcelas agora": desmarcado, salva só a conta. */
  fill: z.boolean(),
  amount_cents: z.number().nullable(),
  installments_count: z.string(),
  current_installment: z.string(),
});
export type LoanFormValues = z.infer<typeof loanFields>;

/** O cadastro do empréstimo como o formulário de FE-061: "já estou pagando" a parcela do mês. */
export function loanPlanValues(
  name: string,
  accountId: string,
  loan: LoanFormValues,
  currentMonth: string,
): PlanFormValues {
  return {
    ...planFormDefaults(
      { description: name, account_id: accountId, amount_cents: loan.amount_cents },
      currentMonth,
    ),
    installments_count: loan.installments_count,
    start_mode: 'paying',
    current_installment: loan.current_installment,
  };
}

/**
 * Formulário da tela. Campos que não valem para o tipo escolhido são ignorados (e enviados como
 * `null`), para trocar de cartão para conta não deixar fechamento ou limite esquecidos.
 */
export const accountFormSchema = z
  .object({
    name: fields.name,
    kind: fields.kind,
    institution: z.string().trim().max(80, t('validation.institution')),
    closing_day: dayField,
    due_day: dayField,
    credit_limit_cents: z.number().int().min(0).nullable(),
    color: z
      .string()
      .trim()
      .refine((v) => v === '' || HEX.test(v), t('validation.color')),
    loan: loanFields,
  })
  .superRefine((v, ctx) => {
    if (v.kind === 'credit_card' && v.due_day === '') {
      ctx.addIssue({ code: 'custom', path: ['due_day'], message: t('validation.dueDayCard') });
    }
    if (v.kind === 'loan' && v.loan.fill) {
      // As regras são as de FE-061. Conta e mês só entram ao salvar: aqui qualquer valor serve.
      const plan = planFormSchema.safeParse(loanPlanValues(v.name, 'nova', v.loan, '2000-01-01'));
      for (const { path, message } of plan.error?.issues ?? []) {
        const field = path[0] === 'description' ? ['name'] : ['loan', ...path];
        ctx.addIssue({ code: 'custom', path: field, message });
      }
    }
  });
export type AccountFormValues = z.input<typeof accountFormSchema>;
export type AccountFormData = z.output<typeof accountFormSchema>;

/** Valores iniciais do formulário: vazio (nova conta) ou a conta a editar. */
export function accountFormDefaults(account?: Account | null, fillLoan = false): AccountFormValues {
  return {
    name: account?.name ?? '',
    kind: account?.kind ?? 'credit_card',
    institution: account?.institution ?? '',
    closing_day: account?.closing_day ?? '',
    due_day: account?.due_day ?? '',
    credit_limit_cents: account?.credit_limit_cents ?? null,
    color: account?.color?.toUpperCase() ?? '',
    loan: { fill: fillLoan, amount_cents: null, installments_count: '', current_installment: '' },
  };
}

type AccountFields = Omit<CreateAccountBody, 'id' | 'sort_order'>;

/** Formulário → campos da API, com `null` no que não vale para o tipo. */
export function toAccountFields(v: AccountFormData): Required<AccountFields> {
  const card = hasCardFields(v.kind);
  return {
    name: v.name,
    kind: v.kind,
    institution: v.institution === '' ? null : v.institution,
    closing_day: card && v.closing_day !== '' ? v.closing_day : null,
    due_day: hasDueDay(v.kind) && v.due_day !== '' ? v.due_day : null,
    credit_limit_cents: card ? v.credit_limit_cents : null,
    color: v.color === '' ? null : v.color.toUpperCase(),
  };
}

/** Só o que mudou em relação à conta (corpo do `PATCH`). Vazio: nada a salvar. */
export function accountChanges(account: Account, v: AccountFormData): UpdateAccountBody {
  const next = toAccountFields(v);
  const body: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(next) as [keyof AccountFields, unknown][]) {
    const current = key === 'color' ? (account.color?.toUpperCase() ?? null) : account[key];
    if (value !== current) body[key] = value;
  }
  return body;
}
