import { describe, expect, it } from 'vitest';
import { keys } from '../keys';
import { canSave } from '../persisted';

type Decision = [key: readonly unknown[], saved: boolean];

/**
 * Cada chave precisa de uma decisão: fica guardada no aparelho ou não (FE-156, D-042)? Sem a linha de uma
 * chave nova, este arquivo não compila.
 */
const DECISIONS: Record<keyof typeof keys, Decision> = {
  me: [keys.me, false],
  pushStatus: [keys.pushStatus, false],
  pushDevice: [keys.pushDevice, false],
  notificationPreferences: [keys.notificationPreferences, false],
  passkeySupport: [keys.passkeySupport, false],
  passkeyOptions: [keys.passkeyOptions, false],
  passkeys: [keys.passkeys, false],
  invitation: [keys.invitation('t'), false],
  registration: [keys.registration, false],
  deviceAccounts: [keys.deviceAccounts, false],
  oauthRequest: [keys.oauthRequest('o'), false],
  workspaces: [keys.workspaces, true],
  debts: [keys.debts, true],
  debt: [keys.debt('p'), true],
  debtPrepaid: [keys.debtPrepaid('p'), true],
  debtPrepaidMovements: [keys.debtPrepaidMovements('p', 'c'), true],
  workspace: [keys.workspace('w'), true],
  cycles: [keys.cycles('w'), true],
  cycle: [keys.cycle('w', 'c'), true],
  summary: [keys.summary('w', 'c'), true],
  deletionPreview: [keys.deletionPreview('w', 'c'), false],
  checklist: [keys.checklist('w', 'c'), true],
  categoryTotals: [keys.categoryTotals('w', 'c', {}), true],
  peopleBalances: [keys.peopleBalances('w', 'c'), true],
  statements: [keys.statements('w', 'c'), true],
  closePreview: [keys.closePreview('w', 'c', 's', '2026-12-28'), false],
  cycleBudgets: [keys.cycleBudgets('w', 'c'), true],
  generalSpending: [keys.generalSpending('w', 'c'), true],
  dueItems: [keys.dueItems('w'), true],
  renewals: [keys.renewals('w'), true],
  comparison: [keys.comparison('w', {}), true],
  budgetsAll: [keys.budgetsAll('w'), true],
  budgets: [keys.budgets('w', null), true],
  goals: [keys.goals('w'), true],
  goal: [keys.goal('w', 'g'), true],
  goalMovements: [keys.goalMovements('w', 'g'), true],
  prepaidCards: [keys.prepaidCards('w'), true],
  prepaidCard: [keys.prepaidCard('w', 'c'), true],
  prepaidMovements: [keys.prepaidMovements('w', 'c'), true],
  prepaidShares: [keys.prepaidShares('w', 'c'), false],
  transactions: [keys.transactions('w', { cycle_id: 'c' }), true],
  accounts: [keys.accounts('w'), true],
  accountsAll: [keys.accountsAll('w'), true],
  categories: [keys.categories('w'), true],
  categoriesAll: [keys.categoriesAll('w'), true],
  people: [keys.people('w'), true],
  peopleAll: [keys.peopleAll('w'), true],
  personBalances: [keys.personBalances('w', 'p'), true],
  splitRules: [keys.splitRules('w'), true],
  splitRulesAll: [keys.splitRulesAll('w'), true],
  splitRule: [keys.splitRule('w', 'r'), true],
  splitPreview: [keys.splitPreview('w', 'r', 100), false],
  plans: [keys.plans('w', {}), true],
  plan: [keys.plan('w', 'p'), true],
  projection: [keys.projection('w', {}), true],
  byAccount: [keys.byAccount('w', {}), true],
  recurring: [keys.recurring('w'), true],
  agentGrants: [keys.agentGrants('w'), false],
  members: [keys.members('w'), false],
  invitations: [keys.invitations('w'), false],
  auditLog: [keys.auditLog('w', {}), false],
  settlements: [keys.settlements('w', {}), true],
};

describe('O que fica guardado no aparelho (FE-156)', () => {
  it.each(Object.entries(DECISIONS))('%s', (_, [key, saved]) => {
    expect(canSave(key)).toBe(saved);
  });

  it('resultado de busca nunca fica', () => {
    expect(canSave(keys.transactions('w', { search: true, q: 'farmácia' }))).toBe(false);
  });
});
