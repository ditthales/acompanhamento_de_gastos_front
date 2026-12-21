import { Table, UnstyledButton } from '@mantine/core';
import { IconArrowDown, IconArrowUp, IconArrowsSort } from '@tabler/icons-react';
import { useMediaQuery } from '@mantine/hooks';
import type { ReactNode } from 'react';
import { t } from '@/i18n/pt-BR';
import classes from './DataTable.module.css';
import { EmptyState } from './EmptyState';
import { MoneyText } from './MoneyText';

/** Abaixo desta largura a tabela vira lista de cartões. */
export const DATA_TABLE_CARDS_QUERY = '(max-width: 40em)'; // 640 px

export interface DataColumn<Row> {
  key: string;
  header: string;
  render: (row: Row) => ReactNode;
  align?: 'left' | 'right' | 'center';
  /** Centavos da linha: a coluna ganha soma no rodapé (com `MoneyText`). */
  sum?: (row: Row) => number;
  /** Some na lista de cartões do celular (ex.: colunas repetidas no título do cartão). */
  hideOnCards?: boolean;
  /** Cabeçalho clicável para ordenar (com `sort`/`onSort` na tabela). */
  sortable?: boolean;
}

export interface DataTableSort {
  key: string;
  direction: 'asc' | 'desc';
}

export interface DataTableProps<Row> {
  /** Nome da tabela para leitores de tela (vira `<caption>` escondido e o rótulo da lista). */
  label: string;
  columns: DataColumn<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  /** Rodapé com as somas das colunas com `sum`. Padrão: quando alguma coluna tem `sum`. */
  withTotals?: boolean;
  /** No lugar da tabela quando não há linhas. */
  empty?: ReactNode;
  /** Linha em destaque (filete à esquerda), por exemplo o ciclo atual. Só visual. */
  highlight?: (row: Row) => boolean;
  /**
   * Ordenação atual. A tabela só mostra e avisa (`onSort`) o clique no cabeçalho de uma coluna
   * `sortable`; quem ordena as linhas é a tela.
   */
  sort?: DataTableSort | null;
  onSort?: (key: string) => void;
}

/**
 * Tabela com colunas declarativas e rodapé de totais. No celular (até 640 px) vira uma lista de
 * cartões, um por linha, com "coluna: valor". Para abrir um item, ponha um link na célula. As somas são feitas aqui só para exibição de linhas
 * já calculadas pelo servidor.
 */
export function DataTable<Row>({
  label,
  columns,
  rows,
  rowKey,
  withTotals,
  empty,
  highlight,
  sort,
  onSort,
}: DataTableProps<Row>) {
  const asCards = useMediaQuery(DATA_TABLE_CARDS_QUERY, false, { getInitialValueInEffect: false });
  const showTotals = (withTotals ?? columns.some((c) => c.sum)) && rows.length > 0;
  const total = (column: DataColumn<Row>) =>
    column.sum ? rows.reduce((acc, row) => acc + column.sum!(row), 0) : null;

  if (rows.length === 0) {
    return <>{empty ?? <EmptyState title={t('components.dataTable.empty')} headingOrder={3} />}</>;
  }

  if (asCards) {
    const summed = columns.filter((c) => c.sum);
    return (
      <ul className={classes.cards} aria-label={label}>
        {rows.map((row) => (
          <li
            key={rowKey(row)}
            className={classes.card}
            data-highlighted={highlight?.(row) || undefined}
          >
            <dl style={{ margin: 0 }}>
              {columns
                .filter((c) => !c.hideOnCards)
                .map((c) => (
                  <div key={c.key} className={classes.field}>
                    <dt>{c.header}</dt>
                    <dd>{c.render(row)}</dd>
                  </div>
                ))}
            </dl>
          </li>
        ))}
        {showTotals && summed.length > 0 && (
          <li className={`${classes.card} ${classes.totals}`}>
            <dl style={{ margin: 0 }}>
              {summed.map((c) => (
                <div key={c.key} className={classes.field}>
                  <dt>{`${t('components.dataTable.total')} · ${c.header}`}</dt>
                  <dd>
                    <MoneyText cents={total(c)!} />
                  </dd>
                </div>
              ))}
            </dl>
          </li>
        )}
      </ul>
    );
  }

  return (
    <Table.ScrollContainer minWidth={0}>
      <Table verticalSpacing="xs">
        <caption style={visuallyHidden}>{label}</caption>
        <Table.Thead>
          <Table.Tr>
            {columns.map((c) => {
              const sorted = sort?.key === c.key ? sort.direction : null;
              const Icon =
                sorted === 'asc' ? IconArrowUp : sorted === 'desc' ? IconArrowDown : IconArrowsSort;
              return (
                <Table.Th
                  key={c.key}
                  ta={c.align}
                  scope="col"
                  aria-sort={
                    c.sortable && onSort
                      ? sorted === 'asc'
                        ? 'ascending'
                        : sorted === 'desc'
                          ? 'descending'
                          : 'none'
                      : undefined
                  }
                >
                  {c.sortable && onSort ? (
                    <UnstyledButton
                      className={classes.sort}
                      data-active={sorted !== null || undefined}
                      onClick={() => onSort(c.key)}
                    >
                      {c.header}
                      <Icon size={14} aria-hidden="true" />
                    </UnstyledButton>
                  ) : (
                    c.header
                  )}
                </Table.Th>
              );
            })}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {rows.map((row) => (
            <Table.Tr
              key={rowKey(row)}
              className={classes.row}
              data-highlighted={highlight?.(row) || undefined}
            >
              {columns.map((c) => (
                <Table.Td key={c.key} ta={c.align}>
                  {c.render(row)}
                </Table.Td>
              ))}
            </Table.Tr>
          ))}
        </Table.Tbody>
        {showTotals && (
          <Table.Tfoot>
            <Table.Tr className={classes.totals}>
              {columns.map((c, i) => {
                const sum = total(c);
                return (
                  <Table.Td key={c.key} ta={c.align}>
                    {sum !== null ? (
                      <MoneyText cents={sum} />
                    ) : i === 0 ? (
                      t('components.dataTable.total')
                    ) : null}
                  </Table.Td>
                );
              })}
            </Table.Tr>
          </Table.Tfoot>
        )}
      </Table>
    </Table.ScrollContainer>
  );
}

/** Escondido da tela, visível para leitor de tela. */
const visuallyHidden = {
  position: 'absolute',
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: 'hidden',
  clip: 'rect(0, 0, 0, 0)',
  whiteSpace: 'nowrap',
  border: 0,
} as const;
