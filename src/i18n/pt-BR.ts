import { accounts } from './pt-BR/accounts';
import { agents } from './pt-BR/agents';
import { audit } from './pt-BR/audit';
import { auth } from './pt-BR/auth';
import { budgets } from './pt-BR/budgets';
import { categories } from './pt-BR/categories';
import { common } from './pt-BR/common';
import { cycles } from './pt-BR/cycles';
import { dashboard } from './pt-BR/dashboard';
import { debts } from './pt-BR/debts';
import { demo } from './pt-BR/demo';
import { goals } from './pt-BR/goals';
import { installments } from './pt-BR/installments';
import { members } from './pt-BR/members';
import { notifications } from './pt-BR/notifications';
import { onboarding } from './pt-BR/onboarding';
import { passkeys } from './pt-BR/passkeys';
import { people } from './pt-BR/people';
import { prepaid } from './pt-BR/prepaid';
import { recurring } from './pt-BR/recurring';
import { reports } from './pt-BR/reports';
import { settings } from './pt-BR/settings';
import { settlements } from './pt-BR/settlements';
import { splitRules } from './pt-BR/split-rules';
import { transactions } from './pt-BR/transactions';
import { workspace } from './pt-BR/workspace';

/**
 * Todos os textos da interface. Nenhum componente escreve texto visível direto no JSX:
 * usa `t('chave')`. Uma tradução futura é outro objeto com a mesma forma.
 *
 * Cada módulo de `src/features/` tem os seus em `pt-BR/<módulo>.ts`, e o que é de todos fica em
 * `pt-BR/common.ts` (FE-184). Aqui eles só se juntam.
 */
export const ptBR = {
  ...accounts,
  ...agents,
  ...audit,
  ...auth,
  ...budgets,
  ...categories,
  ...common,
  ...cycles,
  ...dashboard,
  ...debts,
  ...demo,
  ...goals,
  ...installments,
  ...members,
  ...notifications,
  ...onboarding,
  ...passkeys,
  ...people,
  ...prepaid,
  ...recurring,
  ...reports,
  ...settings,
  ...settlements,
  ...splitRules,
  ...transactions,
  ...workspace,
} as const;

type Messages = typeof ptBR;

/** Caminhos com ponto até as folhas de texto: `'app.name'`, `'errors.generic'`… */
type Leaves<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : Leaves<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

export type MessageKey = Leaves<Messages>;

/** Texto da chave. `vars` troca os `{nome}` do texto: `t('x', { name: 'Ana' })`. */
export function t(key: MessageKey, vars?: Record<string, string | number>): string {
  let node: unknown = ptBR;
  for (const part of key.split('.')) {
    node = (node as Record<string, unknown>)[part];
  }
  const text = node as string;
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}
