import { formatMoney, percent } from '@/lib/money';
import classes from './CategoryCharts.module.css';

/** Uma fatia ou barra: categoria (com `href` para a lista) ou a fatia "Saldo positivo". */
export interface ChartDatum {
  key: string;
  name: string;
  /** Centavos do `share` escolhido; só valores positivos vão para o gráfico. */
  value: number;
  /** Cor da categoria (ou a neutra) ou `url(#…)` da textura do "Saldo positivo". */
  fill: string;
  /** Fração da soma das categorias; `null` no "Saldo positivo", que não entra no total. */
  percent: number | null;
  /** Lista de lançamentos filtrada pela categoria; `null` no "Saldo positivo". */
  href: string | null;
}

/** Dica ao passar o mouse: nome, valor e porcentagem, em texto (nunca na cor da série). */
export function ChartTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: unknown }>;
}) {
  const datum = payload?.[0]?.payload as ChartDatum | undefined;
  if (!active || !datum) return null;
  return (
    <div className={classes.tooltip}>
      <span className={classes.tooltipName}>{datum.name}</span>
      <span className={classes.tooltipValue}>
        {formatMoney(datum.value)}
        {datum.percent !== null && ` (${percent(datum.percent)})`}
      </span>
    </div>
  );
}
