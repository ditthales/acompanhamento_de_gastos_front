import { useReducedMotion } from '@mantine/hooks';
import { useId } from 'react';
import { useNavigate } from 'react-router';
import { Cell, Pie, PieChart, Tooltip } from 'recharts';
import { t } from '@/i18n/pt-BR';
import classes from './CategoryCharts.module.css';
import { ChartTooltip, type ChartDatum } from './ChartTooltip';

const SIZE = 240;

/**
 * Pizza por categoria (FE-042), como a da planilha: uma fatia por categoria na cor dela e, no
 * modo Total, a fatia "Saldo positivo" com textura cinza (o cinza liso já é de "Sem categoria").
 * Os ângulos saem dos valores, não do `percent`, porque o saldo não entra no `total_cents`.
 * Clicar numa fatia abre a lista filtrada; pelo teclado, os links ficam na tabela.
 */
export function CategoryPie({
  data,
  positiveBalanceCents,
}: {
  data: ChartDatum[];
  positiveBalanceCents: number;
}) {
  const navigate = useNavigate();
  const reduceMotion = useReducedMotion();
  const hatchId = `saldo-${useId().replace(/[^a-zA-Z0-9-]/g, '')}`;
  const slices: ChartDatum[] =
    positiveBalanceCents > 0
      ? [
          ...data,
          {
            key: 'positive-balance',
            name: t('dashboard.categories.positiveBalance'),
            value: positiveBalanceCents,
            fill: `url(#${hatchId})`,
            percent: null,
            href: null,
          },
        ]
      : data;

  return (
    <div role="img" aria-label={t('dashboard.categories.pieLabel')} className={classes.pie}>
      <PieChart width={SIZE} height={SIZE} accessibilityLayer={false}>
        <defs>
          <pattern
            id={hatchId}
            width="6"
            height="6"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="6" height="6" className={classes.hatchBase} />
            <line x1="0" y1="0" x2="0" y2="6" className={classes.hatchLine} />
          </pattern>
        </defs>
        <Pie
          data={slices}
          dataKey="value"
          nameKey="name"
          outerRadius={SIZE / 2 - 4}
          startAngle={90}
          endAngle={-270}
          stroke="var(--mantine-color-body)"
          strokeWidth={2}
          isAnimationActive={!reduceMotion}
          animationDuration={500}
        >
          {slices.map((s) => (
            <Cell
              key={s.key}
              fill={s.fill}
              cursor={s.href ? 'pointer' : undefined}
              onClick={s.href ? () => void navigate(s.href!) : undefined}
            />
          ))}
        </Pie>
        <Tooltip content={ChartTooltip} isAnimationActive={false} />
      </PieChart>
    </div>
  );
}
