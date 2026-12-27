import { Button, SegmentedControl, Skeleton, Stack, Text, Title } from '@mantine/core';
import { IconChartBar } from '@tabler/icons-react';
import { useRef } from 'react';
import { Link, useSearchParams } from 'react-router';
import { errorMessage } from '@/api/errors';
import { EmptyState } from '@/components/EmptyState';
import { t } from '@/i18n/pt-BR';
import { CategoryMatrix } from '../components/CategoryMatrix';
import { ChangeHighlights } from '../components/ChangeHighlights';
import classes from '../components/Compare.module.css';
import { CyclesChart } from '../components/CyclesChart';
import { PeriodPicker } from '../components/PeriodPicker';
import { useCyclesReport } from '../hooks/useCyclesReport';
import { periodProblem, readCompareParams, writePeriod } from '../lib/compare-params';

/**
 * Comparar ciclos (`/comparar`, FE-121): receita, despesa e categorias de 6 a 24 ciclos, tudo de
 * `GET {ws}/reports/cycles`. Os controles e a categoria escolhida ficam na URL.
 */
export function ComparePage() {
  const [params, setParams] = useSearchParams();
  const chart = useRef<HTMLElement>(null);
  const compare = readCompareParams(params);
  const { period, share, groupBy } = compare;
  const report = useCyclesReport(compare);
  const update = (change: (current: URLSearchParams) => URLSearchParams) =>
    setParams(change, { replace: true });
  const setParam = (name: string, value: string | null) =>
    update((current) => {
      const next = new URLSearchParams(current);
      if (value === null) next.delete(name);
      else next.set(name, value);
      return next;
    });

  /** Lançamentos do ciclo, na categoria ou no tipo clicado, com o mesmo "Total" ou "Só meu". */
  const hrefOf = (cycleId: string, categoryId?: string | null, type?: 'income' | 'expense') => {
    const query = new URLSearchParams();
    if (categoryId !== undefined) query.set('category_id', categoryId ?? 'none');
    query.set('type', type ?? 'expense');
    if (share === 'mine') query.set('share', 'mine');
    return `/ciclos/${encodeURIComponent(cycleId)}/lancamentos?${query.toString()}`;
  };

  let content;
  if (periodProblem(period)) {
    content = null;
  } else if (report.isLoadingError) {
    content = (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('compare.loadError')} {errorMessage(report.error)}
        </Text>
        <Button variant="default" onClick={() => void report.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  } else if (!report.data) {
    content = (
      <Stack gap="lg" role="status" aria-label={t('app.loading')}>
        <Skeleton height={280} />
        <Skeleton height={220} />
      </Stack>
    );
  } else if (report.data.cycles.length < 2) {
    const only = report.data.cycles[0];
    content = (
      <EmptyState
        icon={<IconChartBar size={30} stroke={1.5} />}
        title={t(only ? 'compare.empty.oneTitle' : 'compare.empty.noneTitle')}
        description={
          only ? t('compare.empty.oneHint', { label: only.label }) : t('compare.empty.noneHint')
        }
        action={
          <Button
            component={Link}
            mt="xs"
            to={only ? `/ciclos/${encodeURIComponent(only.id)}` : '/ciclos'}
          >
            {only ? t('compare.empty.open', { label: only.label }) : t('compare.empty.cycles')}
          </Button>
        }
      />
    );
  } else {
    const data = report.data;
    const category =
      data.categories.find((c) => (c.category_id ?? 'none') === compare.category) ?? null;
    content = (
      <Stack
        gap="xl"
        className={classes.body}
        data-stale={report.isPlaceholderData || undefined}
        aria-busy={report.isPlaceholderData}
      >
        <section ref={chart} aria-labelledby="chart-title" className={classes.chartSection}>
          <h2 id="chart-title" className={classes.sectionTitle}>
            {category
              ? t('compare.chart.categoryTitle', { name: category.name })
              : t('compare.chart.title')}
          </h2>
          <CyclesChart report={data} category={category} />
          {category && (
            <Button variant="subtle" size="compact-sm" onClick={() => setParam('categoria', null)}>
              {t('compare.chart.back')}
            </Button>
          )}
        </section>
        <ChangeHighlights report={data} hrefOf={hrefOf} />
        <CategoryMatrix
          report={data}
          selected={category ? (category.category_id ?? 'none') : null}
          onSelect={(id) => {
            setParam('categoria', id);
            // No celular o gráfico está fora da tela, e o clique pareceria não ter feito nada.
            if (id) chart.current?.scrollIntoView({ block: 'nearest' });
          }}
          hrefOf={hrefOf}
        />
      </Stack>
    );
  }

  return (
    <Stack gap="lg" className={classes.page}>
      <Title order={1} size="h2">
        {t('compare.title')}
      </Title>
      <div className={classes.controls} role="group" aria-label={t('compare.controls')}>
        <PeriodPicker
          period={period}
          shown={report.data?.cycles ?? []}
          onChange={(next) => update((current) => writePeriod(current, next))}
        />
        <SegmentedControl
          aria-label={t('dashboard.categories.share')}
          value={share}
          onChange={(v) => setParam('share', v === 'mine' ? 'mine' : null)}
          data={[
            { value: 'total', label: t('dashboard.categories.shareTotal') },
            { value: 'mine', label: t('dashboard.categories.shareMine') },
          ]}
        />
        <SegmentedControl
          aria-label={t('dashboard.categories.groupBy')}
          value={groupBy}
          onChange={(v) => setParam('group_by', v === 'parent' ? 'parent' : null)}
          data={[
            { value: 'category', label: t('dashboard.categories.groupCategory') },
            { value: 'parent', label: t('dashboard.categories.groupParent') },
          ]}
        />
      </div>
      {content}
    </Stack>
  );
}
