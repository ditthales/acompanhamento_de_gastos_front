import { Anchor, Badge, Text } from '@mantine/core';
import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router';
import { CategoryChip } from '@/components/CategoryChip';
import { DataTable, type DataColumn, type DataTableSort } from '@/components/DataTable';
import type { Category } from '@/features/categories/types';
import { t } from '@/i18n/pt-BR';
import { formatMonth } from '@/lib/dates';
import { installmentLabel } from '@/lib/installments';
import { formatMoney } from '@/lib/money';
import { isLastInstallment, SORTABLE_COLUMNS } from '../lib/sort';
import { planPlace } from '../lib/place';
import { amountOf } from '../lib/plan-math';
import type { InstallmentPlan } from '../types';
import classes from './InstallmentTable.module.css';

export interface InstallmentTableProps {
  plans: InstallmentPlan[];
  categories: Map<string, Category>;
  sort: DataTableSort | null;
  onSort: (key: string) => void;
  empty: ReactNode;
  /** O que me pagam (FE-135): quem paga no lugar do local, sem as colunas de divisão. */
  income?: boolean;
}

/** Receita não se divide: estas colunas só valem para o que eu pago. */
const SPLIT_COLUMNS = ['mine', 'responsibility'];

const money = (cents: number) => <span className={classes.num}>{formatMoney(cents)}</span>;

/** `6/10` com a régua do quanto já passou; fora de andamento, a situação por extenso. */
function CurrentInstallment({ plan }: { plan: InstallmentPlan }) {
  const { state, current_number } = plan.status;
  if (state !== 'active' || current_number === null) {
    return (
      <Text size="sm" c="dimmed">
        {t(`installments.state.${state === 'active' ? 'finished' : state}`)}
      </Text>
    );
  }
  return (
    <span
      className={classes.current}
      title={t('installments.progress', {
        current: current_number,
        total: plan.installments_count,
      })}
    >
      {installmentLabel(current_number, plan.installments_count)}
      <span
        className={classes.track}
        aria-hidden="true"
        style={{ '--done': current_number / plan.installments_count } as CSSProperties}
      />
    </span>
  );
}

/** Tabela de Prestações (FE-060). Os números vêm todos de `status` (BE-080); aqui só formata. */
export function InstallmentTable({
  plans,
  categories,
  sort,
  onSort,
  empty,
  income = false,
}: InstallmentTableProps) {
  const base: DataColumn<InstallmentPlan>[] = [
    {
      key: 'description',
      header: t('installments.columns.description'),
      render: (plan) => (
        <span className={classes.description}>
          <Anchor component={Link} to={`/prestacoes/${encodeURIComponent(plan.id)}`} fw={600}>
            {plan.description}
          </Anchor>
          {isLastInstallment(plan) && (
            <Badge size="sm" variant="light" color="orange" radius="sm" tt="none">
              {t('installments.lastInstallment')}
            </Badge>
          )}
        </span>
      ),
    },
    income
      ? {
          key: 'person',
          header: t('installments.income.person'),
          render: (plan) => plan.counterparty_person_name,
        }
      : {
          key: 'account',
          header: t('installments.columns.account'),
          render: planPlace,
        },
    {
      key: 'category',
      header: t('installments.columns.category'),
      render: (plan) => {
        const category = plan.category_id ? categories.get(plan.category_id) : undefined;
        return category ? <CategoryChip category={category} codeOnly /> : null;
      },
    },
    {
      key: 'current',
      header: t('installments.columns.current'),
      render: (plan) => <CurrentInstallment plan={plan} />,
    },
    {
      key: 'amount',
      header: t('installments.columns.amount'),
      align: 'right',
      render: (plan) => money(amountOf(plan, plan.status.current_number)),
    },
    {
      key: 'mine',
      header: t('installments.columns.mine'),
      align: 'right',
      render: (plan) => money(plan.status.my_installment_cents),
    },
    {
      key: 'remaining',
      header: t('installments.columns.remaining'),
      align: 'right',
      render: (plan) => <span className={classes.num}>{plan.status.remaining}</span>,
    },
    {
      key: 'outstanding',
      header: t(income ? 'installments.income.outstanding' : 'installments.columns.outstanding'),
      align: 'right',
      render: (plan) => money(plan.status.outstanding_cents),
    },
    {
      key: 'endsOn',
      header: t('installments.columns.endsOn'),
      render: (plan) => (
        <span className={classes.num}>{formatMonth(plan.last_reference_month)}</span>
      ),
    },
    {
      key: 'responsibility',
      header: t('installments.columns.responsibility'),
      render: (plan) => t(`installments.responsibility.${plan.status.responsibility}`),
    },
  ];
  const shown = income ? base.filter((c) => !SPLIT_COLUMNS.includes(c.key)) : base;
  const columns = shown.map((column) => ({
    ...column,
    sortable: SORTABLE_COLUMNS.includes(column.key),
  }));

  return (
    <DataTable
      label={t(income ? 'installments.income.tableLabel' : 'installments.tableLabel')}
      columns={columns}
      rows={plans}
      rowKey={(plan) => plan.id}
      highlight={isLastInstallment}
      withTotals={false}
      sort={sort}
      onSort={onSort}
      empty={empty}
    />
  );
}
