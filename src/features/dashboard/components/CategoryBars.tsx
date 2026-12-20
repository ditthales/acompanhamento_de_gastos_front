import { useReducedMotion } from '@mantine/hooks';
import { useNavigate } from 'react-router';
import {
  Bar,
  BarChart,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import classes from './CategoryCharts.module.css';
import { ChartTooltip, type ChartDatum } from './ChartTooltip';

const ROW = 34;

/**
 * Barras horizontais por categoria (FE-042), da maior para a menor (a ordem já vem da API), na
 * cor de cada categoria, com o valor no fim da barra. A porcentagem fica na dica e na tabela.
 */
export function CategoryBars({ data }: { data: ChartDatum[] }) {
  const navigate = useNavigate();
  const reduceMotion = useReducedMotion();

  return (
    <div role="img" aria-label={t('dashboard.categories.barsLabel')} className={classes.bars}>
      <ResponsiveContainer width="100%" height={data.length * ROW + 8}>
        <BarChart
          data={data}
          layout="vertical"
          margin={{ top: 4, right: 96, bottom: 4, left: 0 }}
          barCategoryGap={8}
          accessibilityLayer={false}
        >
          <XAxis type="number" hide domain={[0, 'dataMax']} />
          <YAxis
            type="category"
            dataKey="name"
            width={112}
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 13, fill: 'var(--mantine-color-text)' }}
          />
          <Tooltip
            content={ChartTooltip}
            cursor={{ fill: 'var(--mantine-color-default-hover)' }}
            isAnimationActive={false}
          />
          <Bar
            dataKey="value"
            radius={[0, 4, 4, 0]}
            isAnimationActive={!reduceMotion}
            animationDuration={500}
          >
            {data.map((d) => (
              <Cell
                key={d.key}
                fill={d.fill}
                cursor="pointer"
                onClick={d.href ? () => void navigate(d.href!) : undefined}
              />
            ))}
            <LabelList
              dataKey="value"
              position="right"
              formatter={(value) => formatMoney(Number(value))}
              fill="var(--mantine-color-text)"
              className={classes.barLabel}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
