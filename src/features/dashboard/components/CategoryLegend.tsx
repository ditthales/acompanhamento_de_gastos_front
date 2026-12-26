import { Anchor, Table } from '@mantine/core';
import { Link } from 'react-router';
import { CategoryChip } from '@/components/CategoryChip';
import type { CategoryTotals } from '@/features/cycles/types';
import { t } from '@/i18n/pt-BR';
import { formatMoney, percent } from '@/lib/money';
import { categoryShares } from '../lib/category-shares';
import { shownCents, transactionsHref, type Share } from '../hooks/useCategoryTotals';
import classes from './CategoryCharts.module.css';
import { CategoryReconciliation } from './CategoryReconciliation';

/**
 * Legenda e tabela do gráfico (FE-042): chip na cor da categoria, valor do `share` e %, com o
 * total no rodapé (a soma bate com `total_cents`). É também a alternativa acessível ao gráfico:
 * cada categoria é um link para a lista de lançamentos filtrada.
 *
 * No modo Total, a conta abaixo da tabela explica a diferença para o "Resumo do mês" (FE-147).
 */
export function CategoryLegend({
  cycleId,
  totals,
  share,
  showPositiveBalance,
  reservedInPie,
}: {
  cycleId: string;
  totals: CategoryTotals;
  share: Share;
  showPositiveBalance: boolean;
  /** A pizza está na tela com a fatia do reservado: falta dizer o que ela é. */
  reservedInPie: boolean;
}) {
  const shares = categoryShares(totals.items, share);
  const hasNegative = shares.includes(null);
  return (
    <div className={classes.legend}>
      <Table verticalSpacing={6} horizontalSpacing="xs" className={classes.table}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>{t('dashboard.categories.category')}</Table.Th>
            <Table.Th className={classes.num}>{t('dashboard.categories.amount')}</Table.Th>
            <Table.Th className={classes.num}>{t('dashboard.categories.percent')}</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {totals.items.map((item, i) => (
            <Table.Tr key={item.category_id ?? 'none'}>
              <Table.Td>
                <Anchor
                  component={Link}
                  to={transactionsHref(cycleId, item)}
                  className={classes.categoryLink}
                  title={t('dashboard.categories.open', { name: item.name })}
                >
                  <CategoryChip category={item} />
                </Anchor>
              </Table.Td>
              <Table.Td className={classes.num}>{formatMoney(shownCents(item, share))}</Table.Td>
              <Table.Td className={classes.num}>
                {shares[i] == null ? '–' : percent(shares[i])}
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
        <Table.Tfoot>
          <Table.Tr className={classes.totalRow}>
            <Table.Th scope="row">{t('dashboard.categories.total')}</Table.Th>
            <Table.Td className={classes.num}>{formatMoney(totals.total_cents)}</Table.Td>
            <Table.Td className={classes.num}>
              {!hasNegative && percent(totals.total_cents > 0 ? 1 : 0)}
            </Table.Td>
          </Table.Tr>
        </Table.Tfoot>
      </Table>
      {share === 'total' ? (
        <CategoryReconciliation reconciliation={totals.reconciliation} swatch={reservedInPie} />
      ) : (
        <p className={classes.mineHint}>{t('dashboard.categories.sum.mine')}</p>
      )}
      {reservedInPie && share === 'mine' && (
        <p className={classes.balance}>
          <span className={classes.dotSwatch} aria-hidden="true" />
          <span>
            <span className={classes.balanceName}>{t('dashboard.categories.reserved')}</span>{' '}
            <span className={classes.num}>{formatMoney(totals.budget_reserved_cents)}</span>
            <span className={classes.balanceHint}>{t('dashboard.categories.reservedHint')}</span>
          </span>
        </p>
      )}
      {showPositiveBalance && (
        <p className={classes.balance}>
          <span className={classes.hatchSwatch} aria-hidden="true" />
          <span>
            <span className={classes.balanceName}>{t('dashboard.categories.positiveBalance')}</span>{' '}
            <span className={classes.num}>{formatMoney(totals.positive_balance_cents)}</span>
            <span className={classes.balanceHint}>
              {t('dashboard.categories.positiveBalanceHint')}
            </span>
          </span>
        </p>
      )}
    </div>
  );
}
