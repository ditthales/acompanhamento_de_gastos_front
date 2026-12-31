import {
  Button,
  Group,
  SegmentedControl,
  Skeleton,
  Stack,
  Switch,
  Text,
  Title,
} from '@mantine/core';
import { IconAlertTriangle, IconGauge, IconInfoCircle, IconWallet } from '@tabler/icons-react';
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { errorMessage } from '@/api/errors';
import { CategoryPicker } from '@/components/CategoryPicker';
import { EmptyState } from '@/components/EmptyState';
import { useCan } from '@/features/auth/guards';
import { useCategoryList } from '@/features/categories/hooks/useCategories';
import type { CategoryNode } from '@/features/categories/tree';
import { useSelectedCycle } from '@/features/cycles/selected-cycle';
import type { CycleDetail } from '@/features/cycles/types';
import { useWorkspace } from '@/features/workspace/api';
import { t } from '@/i18n/pt-BR';
import { colorOrNeutral } from '@/lib/color';
import { formatMoney } from '@/lib/money';
import { useBudgets } from '../api';
import { BudgetRow, type BudgetRowProps } from '../components/BudgetRow';
import classes from '../components/Budgets.module.css';
import { useCategorySpending } from '../hooks/useCategorySpending';
import { useGeneralSpending } from '../hooks/useGeneralSpending';
import {
  budgetBranches,
  familyLimits,
  toLimits,
  type FamilyLimits,
  type Limits,
} from '../lib/rows';
import { GENERAL_BUDGET } from '../types';

const SUGGESTIONS = 4;
const NO_LIMITS: Limits = new Map();

/** O orçamento geral como uma linha da tela. */
const GENERAL_ROW = {
  id: GENERAL_BUDGET,
  name: t('budgets.general.name'),
  path: t('budgets.general.name'),
  depth: 0,
  code: null,
  color: null,
  archived_at: null,
} as const;

/** `/cadastros/orcamentos` (FE-090): quanto gastar no geral (FE-180) e por categoria, em todos os ciclos ou num só. */
export function BudgetsPage() {
  const { cycleId, cycle } = useSelectedCycle();
  const workspace = useWorkspace();
  // Espaço sem nenhum ciclo ainda: dá para definir os limites, sem o gasto ao lado.
  return workspace.isPending || (cycleId && !cycle) ? (
    <Loading />
  ) : (
    <Budgets key={cycleId ?? ''} cycle={cycle ?? null} />
  );
}

function Budgets({ cycle }: { cycle: CycleDetail | null }) {
  const [params, setParams] = useSearchParams();
  const canEdit = useCan('editor');
  const categories = useCategoryList();
  const defaults = useBudgets(null);
  const exceptions = useBudgets(cycle?.id);
  const spending = useCategorySpending(cycle?.id ?? '', cycle !== null);
  const generalSpent = useGeneralSpending(cycle?.id ?? '', cycle !== null).data ?? null;

  const [showAll, setShowAll] = useState(false);
  // Linhas pedidas ou mexidas nesta visita: ficam na tela mesmo sem limite.
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [added, setAdded] = useState({ id: '', token: 0 });
  const keep = (id: string) => setTouched((current) => new Set(current).add(id));

  const onlyCycle = cycle !== null && params.get('escopo') === 'ciclo';
  const setScope = (value: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value === 'ciclo') next.set('escopo', value);
        else next.delete('escopo');
        return next;
      },
      { replace: true },
    );

  const defaultLimits = useMemo(() => toLimits(defaults.data ?? []), [defaults.data]);
  const cycleLimits = useMemo(() => toLimits(exceptions.data ?? []), [exceptions.data]);

  const queries = [categories, defaults, ...(cycle ? [exceptions] : [])];
  const failed = queries.find((q) => q.isLoadingError);
  if (failed) {
    return (
      <Frame>
        <Stack gap="sm" align="flex-start">
          <Text role="alert">
            {t('budgets.loadError')} {errorMessage(failed.error)}
          </Text>
          <Button
            variant="default"
            onClick={() => queries.forEach((q) => q.isLoadingError && void q.refetch())}
          >
            {t('actions.retry')}
          </Button>
        </Stack>
      </Frame>
    );
  }
  if (!categories.data || queries.some((q) => q.data === undefined)) return <Loading />;

  const all = categories.data;
  const closed = onlyCycle && cycle.status === 'closed';
  // Ciclo fechado só tem os limites guardados nele (BE-136): o padrão de hoje não entra.
  const fallback = closed ? NO_LIMITS : defaultLimits;
  const limited = new Set([...fallback.keys(), ...cycleLimits.keys()]);
  const shown = closed ? limited : new Set([...limited, ...touched]);
  const branches = budgetBranches(all, limited, showAll && !closed ? null : shown);
  const editable = canEdit && !closed;
  const limitOf = (id: string) =>
    (onlyCycle ? cycleLimits.get(id) : undefined) ?? fallback.get(id) ?? null;

  const add = (id: string) => {
    keep(id);
    setAdded(({ token }) => ({ id, token: token + 1 }));
  };

  const row = (
    category: BudgetRowProps['category'],
    spentCents: number | null,
    icon?: ReactNode,
  ) => (
    <BudgetRow
      category={category}
      icon={icon}
      cycleId={onlyCycle ? cycle.id : null}
      cycleLabel={cycle?.label ?? ''}
      closed={closed}
      defaultCents={fallback.get(category.id) ?? null}
      cycleCents={cycleLimits.get(category.id) ?? null}
      spentCents={spentCents}
      canEdit={editable}
      focusToken={category.id === added.id ? added.token : 0}
      onCommit={() => keep(category.id)}
    />
  );

  const categoryRow = (category: CategoryNode) =>
    row(category, cycle && spending.spentOf(category));

  const hasGeneral = limited.has(GENERAL_BUDGET);
  const suggestions = cycle && editable ? spending.top(SUGGESTIONS) : [];

  return (
    <Frame>
      {cycle && (
        <Stack gap={6}>
          <SegmentedControl
            aria-label={t('budgets.scope')}
            value={onlyCycle ? 'ciclo' : 'todos'}
            onChange={setScope}
            data={[
              { value: 'todos', label: t('budgets.everyCycle') },
              { value: 'ciclo', label: t('budgets.onlyCycle', { cycle: cycle.label }) },
            ]}
            style={{ alignSelf: 'flex-start', maxWidth: '100%' }}
          />
          <Text size="sm" c="dimmed">
            {closed ? t('budgets.closedHint') : t('budgets.spentHint', { cycle: cycle.label })}
          </Text>
        </Stack>
      )}

      {(hasGeneral || editable) && (
        <section className={classes.tree} aria-label={t('budgets.general.name')}>
          {row(
            GENERAL_ROW,
            generalSpent,
            <IconWallet size={18} stroke={1.75} aria-hidden="true" />,
          )}
          <p className={classes.warning}>
            <IconInfoCircle size={16} aria-hidden="true" />
            <span>{t('budgets.general.hint')}</span>
          </p>
        </section>
      )}

      {branches.length === 0 && closed && hasGeneral ? null : branches.length === 0 ? (
        <Stack gap="md">
          <EmptyState
            icon={<IconGauge size={30} stroke={1.5} />}
            title={t(
              closed
                ? 'budgets.empty.closedTitle'
                : hasGeneral
                  ? 'budgets.empty.categoriesTitle'
                  : 'budgets.empty.title',
            )}
            description={t(
              closed
                ? 'budgets.empty.closedBody'
                : canEdit
                  ? 'budgets.empty.body'
                  : 'budgets.empty.viewer',
            )}
          />
          {suggestions.length > 0 && (
            <Stack gap="xs">
              <Text size="sm" fw={600} id="budget-suggestions">
                {t('budgets.empty.suggestions', { cycle: cycle!.label })}
              </Text>
              <ul className={classes.suggestions} aria-labelledby="budget-suggestions">
                {suggestions.map((s) => (
                  <li key={s.id}>
                    <Button
                      variant="default"
                      onClick={() => add(s.id)}
                      aria-label={t('budgets.empty.suggestion', {
                        name: s.name,
                        value: formatMoney(s.cents),
                      })}
                    >
                      {s.name}
                      <Text span inherit c="dimmed" fw={400} ml={8}>
                        {formatMoney(s.cents)}
                      </Text>
                    </Button>
                  </li>
                ))}
              </ul>
            </Stack>
          )}
        </Stack>
      ) : (
        <ul className={classes.tree} aria-label={t('budgets.title')}>
          {branches.map(({ node, children }) => (
            <li
              key={node.id}
              className={classes.branch}
              style={{ '--parent-color': colorOrNeutral(node.color) } as CSSProperties}
            >
              {categoryRow(node)}
              {children.length > 0 && (
                <ul
                  className={classes.children}
                  aria-label={t('budgets.subcategoriesOf', { name: node.name })}
                >
                  {children.map((child) => (
                    <li key={child.id}>{categoryRow(child)}</li>
                  ))}
                </ul>
              )}
              <FamilyWarning name={node.name} family={familyLimits(all, node.id, limitOf)} />
            </li>
          ))}
        </ul>
      )}

      {editable && (
        <Group gap="md" align="flex-end">
          <CategoryPicker
            label={t('budgets.add')}
            placeholder={t('budgets.addPlaceholder')}
            scope="expense"
            value={null}
            onChange={(id) => id && add(id)}
            style={{ flex: '1 1 220px' }}
            maw={360}
          />
          <Switch
            label={t('budgets.showAll')}
            checked={showAll}
            onChange={(event) => setShowAll(event.currentTarget.checked)}
            pb={8}
          />
        </Group>
      )}
    </Frame>
  );
}

/** Pai e filha com limite: os dois são conferidos. Se as filhas somam mais, avisa sem impedir. */
function FamilyWarning({ name, family }: { name: string; family: FamilyLimits | null }) {
  if (!family) return null;
  const Icon = family.exceeds ? IconAlertTriangle : IconInfoCircle;
  return (
    <p className={classes.warning} data-exceeds={family.exceeds || undefined}>
      <Icon size={16} aria-hidden="true" />
      <span>
        {t('budgets.separate', { name })}
        {family.exceeds &&
          ` ${t('budgets.exceeds', {
            name,
            children: formatMoney(family.childrenCents),
            parent: formatMoney(family.parentCents),
          })}`}
      </span>
    </p>
  );
}

function Frame({ children }: { children: ReactNode }) {
  // Sem conexão, o aviso é a faixa do topo.
  const mayEdit = useCan('editor', { evenOffline: true });
  return (
    <Stack gap="lg" maw={760}>
      <Stack gap={4}>
        <Title order={1} size="h2">
          {t('budgets.title')}
        </Title>
        <Text c="dimmed" size="sm" maw={560}>
          {t('budgets.description')}
        </Text>
      </Stack>
      {!mayEdit && (
        <Text size="sm" c="dimmed">
          {t('budgets.readOnly')}
        </Text>
      )}
      {children}
    </Stack>
  );
}

function Loading() {
  return (
    <Stack gap="sm" maw={760} role="status" aria-label={t('app.loading')}>
      <Skeleton height={56} />
      <Skeleton height={56} />
      <Skeleton height={56} />
    </Stack>
  );
}
