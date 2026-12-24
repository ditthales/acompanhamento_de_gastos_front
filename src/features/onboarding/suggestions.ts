import type { AccountFormValues } from '@/features/accounts/schemas';
import type { Category } from '@/features/categories/types';
import type { RecurringFormValues } from '@/features/recurring/schemas';
import type { SplitMethodName } from '@/lib/split';
import { t } from '@/i18n/pt-BR';
import { normalizeSearch } from '@/lib/text';

/** Sugestões de um clique do primeiro acesso (FE-014): abrem o formulário já preenchido. */

const card = (name: string, institution: string, color: string): Partial<AccountFormValues> => ({
  name,
  institution,
  color,
  kind: 'credit_card',
});

export const ACCOUNT_SUGGESTIONS: Partial<AccountFormValues>[] = [
  card('Nubank', 'Nubank', '#820AD1'),
  card('Inter', 'Banco Inter', '#FF7A00'),
  card('Itaú', 'Itaú', '#EC7000'),
  card('PicPay', 'PicPay', '#11C76F'),
  card('Mercado Pago', 'Mercado Pago', '#009EE3'),
  card('Caixa', 'Caixa Econômica Federal', '#005CA9'),
  card('Amazon', 'Amazon', '#FF9900'),
  { name: t('accounts.kinds.checking'), kind: 'checking' },
  { name: t('accounts.kinds.loan'), kind: 'loan' },
];

export const PERSON_SUGGESTIONS = [
  t('onboarding.people.suggestions.partnerF'),
  t('onboarding.people.suggestions.partnerM'),
  t('onboarding.people.suggestions.mother'),
  t('onboarding.people.suggestions.father'),
];

export const SPLIT_SUGGESTIONS: { method: SplitMethodName; name: string }[] = [
  { method: 'income_proportional', name: t('onboarding.split.suggestions.income') },
  { method: 'equal', name: t('onboarding.split.suggestions.equal') },
  { method: 'percent', name: t('onboarding.split.suggestions.percent') },
];

/** `category`: nome na lista padrão do workspace (BE-003); sem ela, o item fica sem categoria. */
export const RECURRING_SUGGESTIONS: {
  type: 'income' | 'expense';
  description: string;
  category?: string;
}[] = [
  {
    type: 'income',
    description: t('onboarding.recurring.suggestions.salary'),
    category: 'Salário',
  },
  { type: 'expense', description: t('onboarding.recurring.suggestions.condo'), category: 'Casa' },
  { type: 'expense', description: t('onboarding.recurring.suggestions.power'), category: 'Casa' },
  {
    type: 'expense',
    description: t('onboarding.recurring.suggestions.internet'),
    category: 'Casa',
  },
  { type: 'expense', description: t('onboarding.recurring.suggestions.phone') },
  { type: 'expense', description: t('onboarding.recurring.suggestions.health'), category: 'Saúde' },
];

/** Valores iniciais do recorrente sugerido, com a categoria que existir no workspace. */
export function recurringInitial(
  { type, description, category }: (typeof RECURRING_SUGGESTIONS)[number],
  categories: Category[],
): Partial<RecurringFormValues> {
  const match = categories.find(
    (c) =>
      category !== undefined &&
      normalizeSearch(c.name) === normalizeSearch(category) &&
      (c.scope === type || c.scope === 'both'),
  );
  return { type, description, category_id: match?.id ?? null };
}

/** Sugestões cujo nome ainda não está na lista (sem acentos nem maiúsculas). */
export function remaining<T>(suggestions: T[], nameOf: (s: T) => string, taken: string[]): T[] {
  const names = new Set(taken.map(normalizeSearch));
  return suggestions.filter((s) => !names.has(normalizeSearch(nameOf(s))));
}
