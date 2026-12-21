import {
  Anchor,
  Button,
  Group,
  Input,
  SegmentedControl,
  Skeleton,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { IconArrowLeft, IconChartBar } from '@tabler/icons-react';
import { lazy, Suspense, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { errorMessage } from '@/api/errors';
import { EmptyState } from '@/components/EmptyState';
import { t } from '@/i18n/pt-BR';
import { formatMonth } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { EndingPlans } from '../components/EndingPlans';
import classes from '../components/Projection.module.css';
import { ProjectionTable } from '../components/ProjectionTable';
import { useProjection } from '../hooks/useProjection';
import {
  firstRelief,
  payingOf,
  type ProjectionItem,
  type ProjectionShare,
} from '../lib/projection';

const ProjectionChart = lazy(() =>
  import('../components/ProjectionChart').then((m) => ({ default: m.ProjectionChart })),
);

const MONTH_OPTIONS = [12, 24, 36] as const;

/** `?from=2026-12` → `2026-12-01`; inválido ou ausente, `undefined` (o servidor escolhe). */
function fromParam(value: string | null): string | undefined {
  return value && /^\d{4}-\d{2}$/.test(value) ? `${value}-01` : undefined;
}

function monthsParam(value: string | null): number {
  const n = Number(value);
  return (MONTH_OPTIONS as readonly number[]).includes(n) ? n : 24;
}

/** O destaque: quando e quanto a parcela mensal cai pela primeira vez no período. */
function Relief({
  items,
  share,
  months,
}: {
  items: ProjectionItem[];
  share: ProjectionShare;
  months: number;
}) {
  const relief = firstRelief(items, share);
  const last = items.at(-1);
  return (
    <section className={classes.relief} aria-live="polite">
      {relief ? (
        <>
          <p className={classes.reliefTitle}>
            {t(`projection.relief.${share}`, {
              month: formatMonth(relief.reliefMonth),
              amount: formatMoney(relief.amountCents),
            })}
          </p>
          <p className={classes.reliefDetail}>
            {t('projection.relief.detail', {
              count: relief.count,
              ending: formatMonth(relief.endMonth),
              before: formatMoney(relief.beforeCents),
              after: formatMoney(relief.afterCents),
            })}
          </p>
        </>
      ) : (
        <>
          <p className={classes.reliefTitle}>{t('projection.relief.none', { months })}</p>
          {last && (
            <p className={classes.reliefDetail}>
              {t('projection.relief.noneBody', {
                amount: formatMoney(payingOf(last, share)),
                last: formatMonth(last.month),
              })}
            </p>
          )}
        </>
      )}
    </section>
  );
}

/**
 * `/prestacoes/projecao` (FE-063): quando o orçamento vai aliviar. A projeção vem pronta do
 * servidor (BE-085), um mês por item, em sequência e sem repetir; aqui só se escolhe o período e
 * a série (Total ou Só meu) e se formata. Os controles ficam na URL (`from`, `months`, `share`).
 */
export function ProjectionPage() {
  const [params, setParams] = useSearchParams();
  const from = fromParam(params.get('from'));
  const months = monthsParam(params.get('months'));
  const share: ProjectionShare = params.get('share') === 'mine' ? 'mine' : 'total';
  const query = useProjection({ from, months });
  const [selected, setSelected] = useState<string | null>(null);

  const setParam = (key: string, value: string | null) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );

  const items = query.data?.items ?? [];
  const hasPlans = items.some((i) => i.total_cents > 0 || i.ending_count > 0);
  const toggle = (month: string) => setSelected((current) => (current === month ? null : month));

  let content;
  if (query.isError) {
    content = (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('projection.loadError')} {errorMessage(query.error)}
        </Text>
        <Button variant="default" onClick={() => void query.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  } else if (!query.data) {
    content = (
      <Stack gap="sm" role="status" aria-label={t('app.loading')}>
        <Skeleton height={72} />
        <Skeleton height={260} />
        <Skeleton height={160} />
      </Stack>
    );
  } else if (!hasPlans) {
    content = (
      <EmptyState
        icon={<IconChartBar size={30} stroke={1.5} />}
        title={t('projection.empty.title')}
        description={t('projection.empty.body')}
        headingOrder={2}
      />
    );
  } else {
    content = (
      <Stack gap="lg" aria-busy={query.isPlaceholderData || undefined}>
        <Relief items={items} share={share} months={months} />
        <section aria-labelledby="projection-chart-title">
          <h2 id="projection-chart-title" className={classes.sectionTitle}>
            {t('projection.chartTitle')}
          </h2>
          <Suspense fallback={<Skeleton height={260} />}>
            <ProjectionChart items={items} share={share} selected={selected} onSelect={toggle} />
          </Suspense>
        </section>
        <div className={classes.split}>
          <ProjectionTable items={items} share={share} selected={selected} onSelect={toggle} />
          <div className={classes.aside}>
            {selected ? (
              <EndingPlans key={selected} month={selected} onClose={() => setSelected(null)} />
            ) : (
              <Text size="sm" c="dimmed">
                {t('projection.ending.hint')}
              </Text>
            )}
          </div>
        </div>
      </Stack>
    );
  }

  return (
    <Stack gap="lg">
      <Stack gap="sm">
        <Anchor component={Link} to="/prestacoes" size="sm" className={classes.back}>
          <IconArrowLeft size={16} aria-hidden="true" />
          {t('projection.back')}
        </Anchor>
        <Title order={1} size="h2">
          {t('projection.title')}
        </Title>
        <Text c="dimmed" size="sm" maw={560}>
          {t('projection.description')}
        </Text>
      </Stack>

      <Group gap="md" align="flex-end">
        <TextInput
          type="month"
          label={t('projection.controls.from')}
          value={(query.data?.from ?? from ?? '').slice(0, 7)}
          onChange={(event) => setParam('from', event.currentTarget.value || null)}
          w={180}
        />
        <Input.Wrapper label={t('projection.controls.months')}>
          <SegmentedControl
            display="flex"
            value={String(months)}
            onChange={(value) => setParam('months', value === '24' ? null : value)}
            data={MONTH_OPTIONS.map((n) => ({
              value: String(n),
              label: t('projection.controls.monthsOption', { n }),
            }))}
          />
        </Input.Wrapper>
        <Input.Wrapper label={t('projection.controls.share')}>
          <SegmentedControl
            display="flex"
            value={share}
            onChange={(value) => setParam('share', value === 'mine' ? 'mine' : null)}
            data={(['total', 'mine'] as const).map((s) => ({
              value: s,
              label: t(`projection.controls.shares.${s}`),
            }))}
          />
        </Input.Wrapper>
      </Group>

      {content}
    </Stack>
  );
}
