import type { Account } from '@/features/accounts/types';
import type { Transaction, TransactionList } from '../types';

export type AccountTotals = TransactionList['totals']['by_account'][number];

export interface AccountGroup {
  /** `null` = "Sem conta". */
  accountId: string | null;
  /** A conta, quando a lista de contas a conhece. */
  account: Account | null;
  items: Transaction[];
  /** Total do filtro inteiro (`totals.by_account`), nunca a soma da página carregada. */
  totals: AccountTotals | null;
}

/**
 * Visão "Por conta" (FE-050): um grupo por conta, na ordem de `sort_order` (e nome), com "Sem
 * conta" no fim. Os grupos vêm das contas que têm lançamento no filtro (`by_account`) ou na página
 * carregada, então um cartão cujos lançamentos ainda estão na próxima página já mostra o total.
 */
export function groupTransactions(
  items: readonly Transaction[],
  accounts: readonly Account[],
  byAccount: readonly AccountTotals[],
  /** Cartões que aparecem mesmo sem compra: a fatura tem o resto da anterior (FE-085). */
  extraAccounts: readonly string[] = [],
): AccountGroup[] {
  const ids = new Set<string | null>([
    ...byAccount.map((b) => b.account_id),
    ...items.map((t) => t.account_id),
    ...extraAccounts,
  ]);
  const known = [...ids].filter((id): id is string => id !== null);
  const groups: AccountGroup[] = known
    .map((id) => ({ id, account: accounts.find((a) => a.id === id) }))
    .sort(
      (a, b) =>
        (a.account?.sort_order ?? Number.MAX_SAFE_INTEGER) -
          (b.account?.sort_order ?? Number.MAX_SAFE_INTEGER) ||
        (a.account?.name ?? '').localeCompare(b.account?.name ?? '', 'pt-BR'),
    )
    .map(({ id, account }) => ({
      accountId: id,
      account: account ?? null,
      items: items.filter((t) => t.account_id === id),
      totals: byAccount.find((b) => b.account_id === id) ?? null,
    }));
  if (ids.has(null)) {
    groups.push({
      accountId: null,
      account: null,
      items: items.filter((t) => t.account_id === null),
      totals: byAccount.find((b) => b.account_id === null) ?? null,
    });
  }
  return groups;
}
