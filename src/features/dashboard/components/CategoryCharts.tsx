import { Button, Group, SegmentedControl, Skeleton, Stack, Text, Title } from '@mantine/core';
import { IconChartPie } from '@tabler/icons-react';
import { lazy, Suspense } from 'react';
import { useSearchParams } from 'react-router';
import { errorMessage } from '@/api/errors';
import { EmptyState } from '@/components/EmptyState';
import { t } from '@/i18n/pt-BR';
import { colorOrNeutral } from '@/lib/color';
import {
  shownCents,
  transactionsHref,
  useCategoryTotals,
  type GroupBy,
  type Share,
} from '../hooks/useCategoryTotals';
import { categoryShares } from '../lib/category-shares';
import classes from './CategoryCharts.module.css';
import { CategoryLegend } from './CategoryLegend';
import type { ChartDatum } from './ChartTooltip';

// O Recharts só é baixado quando o painel desenha um gráfico.
const CategoryPie = lazy(() => import('./CategoryPie').then((m) => ({ default: m.CategoryPie })));
const CategoryBars = lazy(() =>
  import('./CategoryBars').then((m) => ({ default: m.CategoryBars })),
);

type Chart = 'pie' | 'bars';

/** Alternadores na URL (`?share=mine&group_by=parent&chart=bars`); o padrão fica fora dela. */
const PARAMS = {
  share: { name: 'share', fallback: 'total', values: ['total', 'mine'] },
  groupBy: { name: 'group_by', fallback: 'category', values: ['category', 'parent'] },
  chart: { name: 'chart', fallback: 'pie', values: ['pie', 'bars'] },
} as const;

type Param = keyof typeof PARAMS;

function useToggles() {
  const [params, setParams] = useSearchParams();
  const read = <K extends Param>(key: K) => {
    const { name, fallback, values } = PARAMS[key];
    const value = params.get(name);
    return (values as readonly string[]).includes(value ?? '') ? value! : fallback;
  };
  const write = (key: Param, value: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value === PARAMS[key].fallback) next.delete(PARAMS[key].name);
        else next.set(PARAMS[key].name, value);
        return next;
      },
      { replace: true },
    );
  return {
    share: read('share') as Share,
    groupBy: read('groupBy') as GroupBy,
    chart: read('chart') as Chart,
    write,
  };
}

/**
 * Gastos por categoria do painel (FE-042): a pizza e as barras da planilha, sem faixa de `SUMIF`
 * esquecida (o servidor soma todas as contas). Alternadores Total | Só meu, Categoria | Agrupar
 * subcategorias e Pizza | Barras; abaixo do gráfico, a tabela com o total.
 */
export function CategoryCharts({ cycleId }: { cycleId: string }) {
  const { share, groupBy, chart, write } = useToggles();
  const totals = useCategoryTotals(cycleId, { share, groupBy });

  let content;
  if (totals.isLoadingError) {
    content = (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('dashboard.categories.loadError')} {errorMessage(totals.error)}
        </Text>
        <Button variant="default" onClick={() => void totals.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  } else if (!totals.data) {
    content = (
      <div className={classes.layout} role="status" aria-label={t('app.loading')}>
        <Skeleton height={240} circle={chart === 'pie'} />
        <Skeleton height={200} />
      </div>
    );
  } else if (totals.data.items.length === 0) {
    content = (
      <EmptyState
        headingOrder={3}
        icon={<IconChartPie size={30} stroke={1.5} />}
        title={t('dashboard.categories.empty')}
        description={t('dashboard.categories.emptyHint')}
      />
    );
  } else {
    const data = totals.data;
    // Estorno pode deixar uma categoria negativa: ela fica na tabela, mas não vira fatia nem barra.
    const shares = categoryShares(data.items, share);
    const chartData: ChartDatum[] = data.items
      .map((item, i) => ({
        key: item.category_id ?? 'none',
        name: item.name,
        value: shownCents(item, share),
        fill: colorOrNeutral(item.color),
        percent: shares[i] ?? null,
        href: transactionsHref(cycleId, item),
      }))
      .filter((d) => d.value > 0);
    const positiveBalance = share === 'total' ? data.positive_balance_cents : 0;
    const reserved = data.budget_reserved_cents;
    content = (
      <div className={classes.layout} data-chart={chart}>
        <Suspense
          fallback={<Skeleton height={chart === 'pie' ? 240 : 200} circle={chart === 'pie'} />}
        >
          {chart === 'pie' ? (
            <CategoryPie
              data={chartData}
              positiveBalanceCents={positiveBalance}
              reservedCents={reserved}
            />
          ) : (
            <CategoryBars data={chartData} />
          )}
        </Suspense>
        <CategoryLegend
          cycleId={cycleId}
          totals={data}
          share={share}
          showPositiveBalance={chart === 'pie' && positiveBalance > 0}
          reservedInPie={chart === 'pie' && reserved > 0}
        />
      </div>
    );
  }

  return (
    <section aria-labelledby="categories-title">
      <Group justify="space-between" align="center" gap="sm" mb="sm">
        <Title order={2} size="h4" id="categories-title">
          {t('dashboard.categories.title')}
        </Title>
        <Group gap="xs" className={classes.toggles}>
          <SegmentedControl
            size="xs"
            aria-label={t('dashboard.categories.share')}
            value={share}
            onChange={(v) => write('share', v)}
            data={[
              { value: 'total', label: t('dashboard.categories.shareTotal') },
              { value: 'mine', label: t('dashboard.categories.shareMine') },
            ]}
          />
          <SegmentedControl
            size="xs"
            aria-label={t('dashboard.categories.groupBy')}
            value={groupBy}
            onChange={(v) => write('groupBy', v)}
            data={[
              { value: 'category', label: t('dashboard.categories.groupCategory') },
              { value: 'parent', label: t('dashboard.categories.groupParent') },
            ]}
          />
          <SegmentedControl
            size="xs"
            aria-label={t('dashboard.categories.chart')}
            value={chart}
            onChange={(v) => write('chart', v)}
            data={[
              { value: 'pie', label: t('dashboard.categories.chartPie') },
              { value: 'bars', label: t('dashboard.categories.chartBars') },
            ]}
          />
        </Group>
      </Group>
      {content}
    </section>
  );
}
