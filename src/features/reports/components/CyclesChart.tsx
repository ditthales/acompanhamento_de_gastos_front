import { useReducedMotion } from '@mantine/hooks';
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { t } from '@/i18n/pt-BR';
import { colorOrNeutral } from '@/lib/color';
import { formatMonth } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import type { ComparedCategory, ComparedCycle, CycleComparison } from '../types';
import classes from './Compare.module.css';

interface Point {
  id: string;
  label: string;
  month: string;
  planned: boolean;
  /** Reais, só para o desenho; o texto sai sempre dos centavos. */
  bar: number;
  line: number | null;
  cycle: ComparedCycle;
  valueCents: number;
}

const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });

/** Até este tanto de ciclos, a diferença cabe escrita embaixo de cada mês. */
const NET_LABELS_MAX = 6;

const netLabel = ({ cycle }: Point) =>
  `${cycle.net_cents > 0 ? '+' : ''}${compact.format(cycle.net_cents / 100)}`;

const HATCH_ID = 'compare-planned';

function MonthTick({
  x = 0,
  y = 0,
  payload,
  points,
  withNet,
}: {
  x?: number | string;
  y?: number | string;
  payload?: { value: string };
  points: readonly Point[];
  withNet: boolean;
}) {
  const point = points.find((p) => p.id === payload?.value);
  if (!point) return null;
  return (
    <text x={x} y={Number(y) + 12} textAnchor="middle" className={classes.tick}>
      <tspan x={x}>{point.month}</tspan>
      {withNet && (
        <tspan x={x} dy={16} className={classes.tickNet}>
          {netLabel(point)}
        </tspan>
      )}
    </text>
  );
}

function CompareTooltip({
  active,
  payload,
  category,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: unknown }>;
  category: ComparedCategory | null;
}) {
  const point = payload?.[0]?.payload as Point | undefined;
  if (!active || !point) return null;
  const { cycle } = point;
  const rows = category
    ? [
        [category.name, formatMoney(point.valueCents)],
        [t('compare.table.average'), formatMoney(category.average_cents)],
      ]
    : [
        [t('compare.income'), formatMoney(cycle.income_cents)],
        [t('compare.expense'), formatMoney(cycle.expense_cents)],
        [t('compare.net'), formatMoney(cycle.net_cents, { sign: 'always' })],
      ];
  return (
    <div className={classes.tooltip}>
      <span className={classes.tooltipTitle}>
        {cycle.label}
        {point.planned && ` (${t('compare.planned').toLowerCase()})`}
      </span>
      {rows.map(([name, value]) => (
        <span key={name} className={classes.tooltipRow}>
          <span>{name}</span>
          <strong>{value}</strong>
        </span>
      ))}
    </div>
  );
}

/**
 * Receita e despesa por ciclo (FE-121). As despesas são colunas e as receitas, uma linha com pontos:
 * quem não distingue as cores lê pela forma, e coluna acima da linha é ciclo no vermelho. Com uma
 * categoria escolhida, só as colunas dela, na sua cor, e a média tracejada. Ciclo planejado é
 * listrado. Tudo está também na tabela abaixo.
 */
export function CyclesChart({
  report,
  category,
}: {
  report: CycleComparison;
  category: ComparedCategory | null;
}) {
  const reduceMotion = useReducedMotion();
  const points: Point[] = report.cycles.map((cycle, i) => {
    const valueCents = category ? (category.values_cents[i] ?? 0) : cycle.expense_cents;
    return {
      id: cycle.id,
      label: cycle.label,
      month: formatMonth(cycle.reference_month),
      planned: cycle.status === 'planned',
      bar: valueCents / 100,
      line: category ? null : cycle.income_cents / 100,
      cycle,
      valueCents,
    };
  });
  const fill = category ? colorOrNeutral(category.color) : 'var(--expense)';
  const withNet = !category && points.length <= NET_LABELS_MAX;
  /** O que o Recharts mede para saber quantos meses cabem: sem isto, ele mede o id do ciclo. */
  const widestLabel = (id: string) => {
    const point = points.find((p) => p.id === id);
    if (!point) return '';
    return withNet && netLabel(point).length > point.month.length ? netLabel(point) : point.month;
  };
  const hasPlanned = points.some((p) => p.planned);

  return (
    <div className={classes.chart}>
      <ul className={classes.legend} aria-hidden="true">
        {!category && (
          <li>
            <span className={classes.lineKey} />
            {t('compare.income')}
          </li>
        )}
        <li>
          <span className={classes.barKey} style={{ background: fill }} />
          {category ? category.name : t('compare.expense')}
        </li>
        {category && (
          <li>
            <span className={classes.averageKey} />
            {t('compare.averageValue', { value: formatMoney(category.average_cents) })}
          </li>
        )}
        {hasPlanned && (
          <li>
            <span className={classes.plannedKey} style={{ color: fill }} />
            {t('compare.planned')}
          </li>
        )}
      </ul>
      <div
        role="img"
        aria-label={
          category
            ? t('compare.chart.category', { name: category.name })
            : t('compare.chart.overview')
        }
      >
        <ResponsiveContainer width="100%" height={280}>
          <ComposedChart
            data={points}
            margin={{ top: 12, right: 8, bottom: 4, left: 0 }}
            accessibilityLayer={false}
          >
            <defs>
              <pattern
                id={HATCH_ID}
                width={6}
                height={6}
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <rect width={6} height={6} style={{ fill }} fillOpacity={0.18} />
                <rect width={2} height={6} style={{ fill }} />
              </pattern>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--mantine-color-default-border)" />
            <XAxis
              dataKey="id"
              tickLine={false}
              axisLine={{ stroke: 'var(--mantine-color-default-border)' }}
              height={withNet ? 44 : 28}
              tick={<MonthTick points={points} withNet={withNet} />}
              tickFormatter={widestLabel}
              interval="equidistantPreserveEnd"
              minTickGap={4}
            />
            <YAxis
              width={56}
              tickLine={false}
              axisLine={false}
              tickFormatter={(value: number) => compact.format(value)}
              tick={{ fontSize: 12, fill: 'var(--mantine-color-dimmed)' }}
            />
            <Tooltip
              content={<CompareTooltip category={category} />}
              cursor={{ fill: 'var(--mantine-color-default-hover)' }}
              isAnimationActive={false}
            />
            <Bar
              dataKey="bar"
              maxBarSize={24}
              radius={[4, 4, 0, 0]}
              isAnimationActive={!reduceMotion}
              animationDuration={400}
            >
              {points.map((p) => (
                <Cell key={p.id} fill={p.planned ? `url(#${HATCH_ID})` : fill} />
              ))}
            </Bar>
            {category && category.average_cents > 0 && (
              <ReferenceLine
                y={category.average_cents / 100}
                stroke="var(--mantine-color-dimmed)"
                strokeWidth={1.5}
                strokeDasharray="6 4"
              />
            )}
            {!category && (
              <Line
                dataKey="line"
                type="linear"
                stroke="var(--income)"
                strokeWidth={2}
                dot={{
                  r: 5,
                  fill: 'var(--income)',
                  stroke: 'var(--mantine-color-body)',
                  strokeWidth: 2,
                }}
                activeDot={false}
                isAnimationActive={!reduceMotion}
                animationDuration={400}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
