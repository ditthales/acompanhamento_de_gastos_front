import { useReducedMotion } from '@mantine/hooks';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { t } from '@/i18n/pt-BR';
import { formatMonth } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { endingOf, payingOf, type ProjectionItem, type ProjectionShare } from '../lib/projection';
import classes from './Projection.module.css';

const compact = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  notation: 'compact',
  maximumFractionDigits: 1,
});

interface Datum {
  month: string;
  label: string;
  value: number;
  ending: number;
  count: number;
}

function ProjectionTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: unknown }>;
}) {
  const datum = payload?.[0]?.payload as Datum | undefined;
  if (!active || !datum) return null;
  return (
    <div className={classes.tooltip}>
      <span className={classes.tooltipName}>{datum.label}</span>
      <span>{t('projection.tooltip.paying', { amount: formatMoney(datum.value) })}</span>
      {datum.count > 0 && (
        <span>
          {t('projection.tooltip.ending', {
            count: datum.count,
            amount: formatMoney(datum.ending),
          })}
        </span>
      )}
    </div>
  );
}

export interface ProjectionChartProps {
  items: ProjectionItem[];
  share: ProjectionShare;
  selected: string | null;
  /** Clique numa barra de mês em que algum plano termina. */
  onSelect: (month: string) => void;
}

/**
 * Barras por mês (FE-063): quanto se paga de parcelas, no total ou só a minha parte. Uma série
 * só, numa cor; a queda de uma barra para a seguinte é o alívio. O mês aberto na lista fica mais
 * escuro. Os números exatos ficam na tabela logo abaixo.
 */
export function ProjectionChart({ items, share, selected, onSelect }: ProjectionChartProps) {
  const reduceMotion = useReducedMotion();
  const data: Datum[] = items.map((item) => ({
    month: item.month,
    label: formatMonth(item.month),
    value: payingOf(item, share),
    ending: endingOf(item, share),
    count: item.ending_count,
  }));
  const first = data[0]?.label ?? '';
  const last = data.at(-1)?.label ?? '';

  return (
    <div
      role="img"
      aria-label={t('projection.chartLabel', { first, last })}
      className={classes.chart}
    >
      <ResponsiveContainer width="100%" height={260}>
        <BarChart
          data={data}
          margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
          barCategoryGap="18%"
          accessibilityLayer={false}
        >
          <CartesianGrid vertical={false} stroke="var(--mantine-color-gray-2)" />
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={{ stroke: 'var(--mantine-color-gray-4)' }}
            tick={{ fontSize: 12, fill: 'var(--mantine-color-dimmed)' }}
            interval="preserveStartEnd"
            minTickGap={12}
          />
          <YAxis
            width={72}
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 12, fill: 'var(--mantine-color-dimmed)' }}
            tickFormatter={(cents: number) => compact.format(cents / 100)}
          />
          <Tooltip
            content={ProjectionTooltip}
            cursor={{ fill: 'var(--mantine-color-default-hover)' }}
            isAnimationActive={false}
          />
          <Bar
            dataKey="value"
            radius={[4, 4, 0, 0]}
            isAnimationActive={!reduceMotion}
            animationDuration={400}
          >
            {data.map((d) => (
              <Cell
                key={d.month}
                fill={
                  d.month === selected
                    ? 'var(--mantine-color-teal-8)'
                    : 'var(--mantine-color-teal-5)'
                }
                cursor={d.count > 0 ? 'pointer' : undefined}
                onClick={d.count > 0 ? () => onSelect(d.month) : undefined}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
