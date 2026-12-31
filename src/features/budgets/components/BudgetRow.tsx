import { Anchor, Text } from '@mantine/core';
import type { ReactNode } from 'react';
import { errorMessage } from '@/api/errors';
import { toast } from '@/components/Toast';
import type { CategoryNode } from '@/features/categories/tree';
import { t } from '@/i18n/pt-BR';
import { colorOrNeutral, readableTextColor } from '@/lib/color';
import { formatMoney } from '@/lib/money';
import { useSaveBudget } from '../api';
import { BudgetInput } from './BudgetInput';
import classes from './Budgets.module.css';

export interface BudgetRowProps {
  /** A categoria ou, no orçamento geral, os mesmos campos com `GENERAL_BUDGET` no `id`. */
  category: Pick<CategoryNode, 'id' | 'name' | 'path' | 'depth' | 'code' | 'color' | 'archived_at'>;
  /** No lugar do código da categoria. */
  icon?: ReactNode;
  /** Ciclo do limite editado, ou `null` para o que vale em todos. */
  cycleId: string | null;
  /** Nome do ciclo selecionado, para dizer de quando é a exceção. */
  cycleLabel: string;
  /** O ciclo editado está fechado: o limite foi guardado ao fechar, e não há padrão a comparar. */
  closed: boolean;
  defaultCents: number | null;
  /** O limite próprio do ciclo selecionado, se há. */
  cycleCents: number | null;
  /** A minha parte do gasto no ciclo selecionado; `null` enquanto carrega. */
  spentCents: number | null;
  canEdit: boolean;
  focusToken: number;
  onCommit: () => void;
}

/** Uma categoria, ou o geral: código, nome, gasto do ciclo e o campo do limite. */
export function BudgetRow({
  category,
  icon,
  cycleId,
  cycleLabel,
  closed,
  defaultCents,
  cycleCents,
  spentCents,
  canEdit,
  focusToken,
  onCommit,
}: BudgetRowProps) {
  const { id, name } = category;
  const child = category.depth === 1;
  const color = colorOrNeutral(category.color);
  const saved = cycleId ? cycleCents : defaultCents;
  const shown = cycleId ? (cycleCents ?? defaultCents) : defaultCents;
  // Arquivada não recebe limite (`archived_reference`): só mostra o que tem.
  const editable = canEdit && category.archived_at === null;

  return (
    <div className={classes.row} data-child={child || undefined}>
      <span
        className={classes.code}
        style={{ backgroundColor: color, color: readableTextColor(color) }}
        aria-hidden={category.code ? undefined : true}
      >
        {icon ?? category.code ?? ''}
      </span>
      <div className={classes.body}>
        <Text fw={child ? 500 : 600} truncate>
          {category.depth === 0 ? category.path : name}
        </Text>
        {!closed && (
          <LimitNote
            category={category}
            cycleId={cycleId}
            cycleLabel={cycleLabel}
            defaultCents={defaultCents}
            cycleCents={cycleCents}
            canEdit={editable}
          />
        )}
      </div>
      <span className={classes.spent}>
        {spentCents !== null && t('budgets.spent', { value: formatMoney(spentCents) })}
      </span>
      {editable ? (
        <BudgetInput
          key={cycleId ?? 'default'}
          categoryId={id}
          name={name}
          cycleId={cycleId}
          saved={saved}
          fallback={cycleId ? defaultCents : null}
          focusToken={focusToken}
          onCommit={onCommit}
        />
      ) : (
        <Text size="sm" className={classes.limit}>
          {shown === null
            ? t('budgets.noLimit')
            : t('budgets.limitValue', { value: formatMoney(shown) })}
        </Text>
      )}
    </div>
  );
}

/** Como o padrão e a exceção do ciclo se relacionam, quando os dois existem ou diferem. */
function LimitNote({
  category: { id, name },
  cycleId,
  cycleLabel,
  defaultCents,
  cycleCents,
  canEdit,
}: Pick<
  BudgetRowProps,
  'category' | 'cycleId' | 'cycleLabel' | 'defaultCents' | 'cycleCents' | 'canEdit'
>) {
  const reset = useSaveBudget(id, cycleId);
  if (cycleCents === null) return null;
  if (!cycleId) {
    return (
      <Text size="xs" c="dimmed">
        {t('budgets.cycleException', { value: formatMoney(cycleCents), cycle: cycleLabel })}
      </Text>
    );
  }
  if (defaultCents === null || !canEdit) {
    return (
      <Text size="xs" c="dimmed">
        {defaultCents === null
          ? t('budgets.onlyThisCycle')
          : t('budgets.defaultValue', { value: formatMoney(defaultCents) })}
      </Text>
    );
  }
  const value = formatMoney(defaultCents);
  return (
    <Anchor
      component="button"
      type="button"
      size="xs"
      ta="left"
      c="var(--mantine-color-teal-light-color)"
      disabled={reset.isPending}
      aria-label={t('budgets.useDefaultLabel', { name, value })}
      onClick={() =>
        reset.mutate(null, {
          onError: (error) =>
            toast.error(t('budgets.saveError', { name, reason: errorMessage(error) })),
        })
      }
    >
      {t('budgets.useDefault', { value })}
    </Anchor>
  );
}
