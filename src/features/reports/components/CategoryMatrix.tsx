import { Anchor, ScrollArea, Table, UnstyledButton, VisuallyHidden } from '@mantine/core';
import { Link } from 'react-router';
import { MoneyText } from '@/components/MoneyText';
import { t } from '@/i18n/pt-BR';
import { colorOrNeutral } from '@/lib/color';
import { formatMoney } from '@/lib/money';
import type { ComparedCycle, CycleComparison } from '../types';
import classes from './Compare.module.css';

export interface CategoryMatrixProps {
  report: CycleComparison;
  /** Id da categoria no gráfico (`none` = sem categoria), ou `null`. */
  selected: string | null;
  onSelect: (category: string | null) => void;
  hrefOf: (cycleId: string, categoryId?: string | null, type?: 'income' | 'expense') => string;
}

/**
 * A tabela da comparação (FE-121), que é também a alternativa ao gráfico: tudo o que ele mostra está
 * aqui em número. O nome da categoria liga e desliga ela no gráfico; o valor abre os lançamentos. A
 * primeira coluna fica parada enquanto o resto rola.
 */
export function CategoryMatrix({ report, selected, onSelect, hrefOf }: CategoryMatrixProps) {
  const { cycles, categories } = report;
  const cell = (cycle: ComparedCycle, cents: number, name: string, href: string) => (
    <Table.Td key={cycle.id} className={classes.num} data-planned={isPlanned(cycle)}>
      {cents === 0 ? (
        <span className={classes.zero}>
          <span aria-hidden="true">–</span>
          <VisuallyHidden>{formatMoney(0)}</VisuallyHidden>
        </span>
      ) : (
        <Anchor
          component={Link}
          to={href}
          c="inherit"
          inherit
          aria-label={t('compare.table.open', {
            name,
            label: cycle.label,
            value: formatMoney(cents),
          })}
        >
          {formatMoney(cents)}
        </Anchor>
      )}
    </Table.Td>
  );

  return (
    <div>
      <h2 id="matrix-title" className={classes.sectionTitle}>
        {t('compare.table.title')}
      </h2>
      <ScrollArea
        type="auto"
        offsetScrollbars="x"
        viewportProps={{ tabIndex: 0, role: 'region', 'aria-labelledby': 'matrix-title' }}
      >
        <Table className={classes.matrix} verticalSpacing={6} horizontalSpacing="sm">
          <Table.Thead>
            <Table.Tr>
              <Table.Th scope="col" className={classes.sticky}>
                {t('compare.table.category')}
              </Table.Th>
              {cycles.map((cycle) => (
                <Table.Th
                  key={cycle.id}
                  scope="col"
                  className={classes.num}
                  data-planned={isPlanned(cycle)}
                >
                  <Anchor
                    component={Link}
                    to={`/ciclos/${encodeURIComponent(cycle.id)}`}
                    c="inherit"
                    inherit
                  >
                    {cycle.label}
                  </Anchor>
                  {cycle.status !== 'closed' && (
                    <span className={classes.status}>
                      {t(cycle.status === 'open' ? 'compare.current' : 'compare.planned')}
                    </span>
                  )}
                </Table.Th>
              ))}
              <Table.Th scope="col" className={classes.num}>
                {t('compare.table.average')}
              </Table.Th>
              <Table.Th scope="col" className={classes.num}>
                {t('compare.table.total')}
              </Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody className={classes.flowRows}>
            {(['income', 'expense'] as const).map((type) => {
              const name = t(`compare.${type}`);
              return (
                <Table.Tr key={type}>
                  <Table.Th scope="row" className={classes.sticky}>
                    {name}
                  </Table.Th>
                  {cycles.map((c) =>
                    cell(c, c[`${type}_cents`], name, hrefOf(c.id, undefined, type)),
                  )}
                  <Table.Td colSpan={2} />
                </Table.Tr>
              );
            })}
            <Table.Tr>
              <Table.Th scope="row" className={classes.sticky}>
                {t('compare.net')}
              </Table.Th>
              {cycles.map((c) => (
                <Table.Td key={c.id} className={classes.num} data-planned={isPlanned(c)}>
                  <MoneyText cents={c.net_cents} tone="auto" sign="always" />
                </Table.Td>
              ))}
              <Table.Td colSpan={2} />
            </Table.Tr>
          </Table.Tbody>
          <Table.Tbody>
            {categories.map((category) => {
              const id = category.category_id ?? 'none';
              const pressed = id === selected;
              return (
                <Table.Tr key={id} data-selected={pressed || undefined}>
                  <Table.Th scope="row" className={classes.sticky}>
                    <UnstyledButton
                      className={classes.categoryButton}
                      aria-pressed={pressed}
                      aria-label={t('compare.table.select', { name: category.name })}
                      onClick={() => onSelect(pressed ? null : id)}
                    >
                      <span
                        className={classes.swatch}
                        style={{ background: colorOrNeutral(category.color) }}
                        aria-hidden="true"
                      />
                      <span className={classes.categoryName}>{category.name}</span>
                    </UnstyledButton>
                  </Table.Th>
                  {cycles.map((c, i) =>
                    cell(
                      c,
                      category.values_cents[i] ?? 0,
                      category.name,
                      hrefOf(c.id, category.category_id),
                    ),
                  )}
                  <Table.Td className={classes.num}>{formatMoney(category.average_cents)}</Table.Td>
                  <Table.Td className={classes.num}>{formatMoney(category.total_cents)}</Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      </ScrollArea>
      <p className={classes.note}>{t('compare.table.note')}</p>
    </div>
  );
}

const isPlanned = (cycle: ComparedCycle) => cycle.status === 'planned' || undefined;
