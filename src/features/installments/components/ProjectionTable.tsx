import { UnstyledButton } from '@mantine/core';
import { DataTable, type DataColumn } from '@/components/DataTable';
import { t } from '@/i18n/pt-BR';
import { formatMonth } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { endingOf, payingOf, type ProjectionItem, type ProjectionShare } from '../lib/projection';
import classes from './Projection.module.css';

export interface ProjectionTableProps {
  items: ProjectionItem[];
  share: ProjectionShare;
  selected: string | null;
  onSelect: (month: string) => void;
}

const money = (cents: number) => <span className={classes.num}>{formatMoney(cents)}</span>;

/**
 * Tabela mês a mês (FE-063): mês, quanto se paga, quanto termina (com quantos planos) e a minha
 * parte. Um mês por linha, em sequência e sem repetir, como vem do servidor. O valor que termina
 * é um botão que abre a lista dos planos daquele mês.
 */
export function ProjectionTable({ items, share, selected, onSelect }: ProjectionTableProps) {
  const columns: DataColumn<ProjectionItem>[] = [
    {
      key: 'month',
      header: t('projection.columns.month'),
      render: (item) => <span className={classes.num}>{formatMonth(item.month)}</span>,
    },
    {
      key: 'paying',
      header: t('projection.columns.paying'),
      align: 'right',
      render: (item) => money(payingOf(item, share)),
    },
    {
      key: 'ending',
      header: t('projection.columns.ending'),
      align: 'right',
      render: (item) =>
        item.ending_count > 0 ? (
          <UnstyledButton
            className={classes.endingButton}
            aria-pressed={item.month === selected}
            aria-label={`${t('projection.endingLabel', { month: formatMonth(item.month) })}: ${t(
              `projection.endingButton.${item.ending_count === 1 ? 'one' : 'other'}`,
              { amount: formatMoney(endingOf(item, share)), count: item.ending_count },
            )}`}
            onClick={() => onSelect(item.month)}
          >
            {t(`projection.endingButton.${item.ending_count === 1 ? 'one' : 'other'}`, {
              amount: formatMoney(endingOf(item, share)),
              count: item.ending_count,
            })}
          </UnstyledButton>
        ) : (
          <span className={classes.none}>{t('projection.endingNone')}</span>
        ),
    },
    {
      key: 'mine',
      header: t('projection.columns.mine'),
      align: 'right',
      render: (item) => money(item.my_cents),
    },
  ];
  return (
    <DataTable
      label={t('projection.tableLabel')}
      columns={columns}
      rows={items}
      rowKey={(item) => item.month}
      highlight={(item) => item.month === selected}
      withTotals={false}
    />
  );
}
