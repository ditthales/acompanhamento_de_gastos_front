import { Anchor } from '@mantine/core';
import { IconArrowDown, IconArrowUp } from '@tabler/icons-react';
import { Link } from 'react-router';
import { t } from '@/i18n/pt-BR';
import { colorOrNeutral } from '@/lib/color';
import { formatMoney } from '@/lib/money';
import { highlights, type Highlight } from '../lib/change';
import type { CycleComparison } from '../types';
import classes from './Compare.module.css';

const whole = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 0 });

function sentence({ ratio, diffCents, averageCents }: Highlight): string {
  if (ratio === null) return t('compare.changes.noAverage', { value: formatMoney(averageCents) });
  return t(diffCents > 0 ? 'compare.changes.above' : 'compare.changes.below', {
    percent: whole.format(Math.abs(ratio)),
  });
}

/** O que mais mudou no ciclo atual contra a média do período (FE-121). */
export function ChangeHighlights({
  report,
  hrefOf,
}: {
  report: CycleComparison;
  hrefOf: (cycleId: string, categoryId: string | null) => string;
}) {
  const items = highlights(report);
  const current = report.cycles.find((c) => c.status === 'open');
  if (!current || items.length === 0) return null;
  return (
    <section aria-labelledby="changes-title">
      <h2 id="changes-title" className={classes.sectionTitle}>
        {t('compare.changes.title', { label: current.label })}
      </h2>
      <ul className={classes.changes}>
        {items.map((item) => {
          const Arrow = item.diffCents > 0 ? IconArrowUp : IconArrowDown;
          return (
            <li key={item.categoryId ?? 'none'} className={classes.change}>
              <span
                className={classes.swatch}
                style={{ background: colorOrNeutral(item.color) }}
                aria-hidden="true"
              />
              <span>
                <Anchor
                  component={Link}
                  to={hrefOf(current.id, item.categoryId)}
                  c="inherit"
                  fw={600}
                  inherit
                >
                  {t('compare.changes.item', {
                    name: item.name,
                    value: formatMoney(item.valueCents),
                  })}
                </Anchor>
                <span className={classes.changeText}>
                  <Arrow size={14} aria-hidden="true" />
                  {sentence(item)}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
