import {
  ActionIcon,
  Badge,
  Group,
  Stack,
  Text,
  Title,
  Tooltip,
  VisuallyHidden,
} from '@mantine/core';
import { IconArchive, IconPencil, IconRestore } from '@tabler/icons-react';
import { CategoryChip } from '@/components/CategoryChip';
import type { Account } from '@/features/accounts/types';
import type { Category } from '@/features/categories/types';
import type { Person } from '@/features/people/types';
import { manualSharesText } from '@/features/split-rules/lib/split-editor';
import type { SplitRule } from '@/features/split-rules/types';
import { t } from '@/i18n/pt-BR';
import { formatDate, formatMonth } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { recurringPhase, type RecurringPhase } from '../schemas';
import { renewsInText } from '../hooks/useRenewals';
import { intervalText, isMonthly } from '../lib/interval';
import type { RecurringTemplate } from '../types';
import classes from './RecurringList.module.css';

export interface RecurringLookups {
  accounts: Map<string, Account>;
  categories: Map<string, Category>;
  people: Map<string, Person>;
  rules: Map<string, SplitRule>;
}

export interface RecurringSectionProps {
  type: 'income' | 'expense';
  /** Itens desta seção, já filtrados pela busca e pelo "Mostrar arquivados". */
  items: RecurringTemplate[];
  /** Soma mensal dos ativos (`totals` de BE-090). */
  totalCents: number;
  /** Média por mês do que não é mensal (FE-188). */
  nonMonthlyCents: number;
  /** Mês de hoje (dia 1), para "Encerrado" e "Começa em". */
  currentMonth: string;
  lookups: RecurringLookups;
  /** Dias até renovar, dos que estão perto (FE-189). */
  renewsIn: Map<string, number>;
  canEdit: boolean;
  busyId: string | null;
  /** O item aberto pelo checklist: a linha fica destacada e à vista (FE-169). */
  highlightedId?: string | null;
  onEdit: (template: RecurringTemplate) => void;
  onArchive: (template: RecurringTemplate) => void;
  onRestore: (template: RecurringTemplate) => void;
}

/** Fora do componente, para rolar só quando a linha aparece, e não a cada render. */
const scrollToRow = (row: HTMLLIElement | null) => row?.scrollIntoView({ block: 'center' });

function phaseBadge(phase: RecurringPhase, template: RecurringTemplate) {
  if (phase === 'active') return null;
  const label =
    phase === 'archived'
      ? t('registry.archived')
      : phase === 'ended'
        ? t('recurring.phase.ended')
        : t('recurring.phase.upcoming', { month: formatMonth(template.starts_on_month) });
  return (
    <Badge size="sm" variant="light" color="gray" radius="sm" tt="none">
      {label}
    </Badge>
  );
}

/** O dia da folha: o do mês ou, fora do mensal, o da próxima renovação. */
const leafDay = (template: RecurringTemplate) =>
  isMonthly(template)
    ? template.day_of_month
    : template.next_on && Number(template.next_on.slice(8, 10));

function period(template: RecurringTemplate) {
  if (!isMonthly(template)) {
    return [
      intervalText(template),
      template.next_on && t('recurring.next', { date: formatDate(template.next_on) }),
      template.ends_on_month &&
        t('recurring.until', { month: formatMonth(template.ends_on_month) }),
    ].filter(Boolean);
  }
  const start = formatMonth(template.starts_on_month);
  return [
    template.ends_on_month
      ? t('recurring.range', { start, end: formatMonth(template.ends_on_month) })
      : t('recurring.since', { month: start }),
  ];
}

/**
 * Uma seção da tela de recorrentes (FE-024): "Receitas" ou "Despesas", com a soma mensal no
 * cabeçalho e uma linha por item. Encerrados, futuros e arquivados ficam esmaecidos, com o motivo.
 */
export function RecurringSection({
  type,
  items,
  totalCents,
  nonMonthlyCents,
  currentMonth,
  lookups,
  renewsIn,
  canEdit,
  busyId,
  highlightedId = null,
  onEdit,
  onArchive,
  onRestore,
}: RecurringSectionProps) {
  const headingId = `recurring-${type}`;
  return (
    <section className={classes.section} data-type={type} aria-labelledby={headingId}>
      <div className={classes.header}>
        <Title order={2} size="h4" id={headingId}>
          {t(`recurring.sections.${type}`)}
        </Title>
        <span className={classes.total}>
          {t('recurring.perMonth', { amount: formatMoney(totalCents) })}
        </span>
      </div>
      {nonMonthlyCents > 0 && (
        <Text size="sm" c="dimmed" className={classes.average}>
          {t('recurring.nonMonthly', { amount: formatMoney(nonMonthlyCents) })}
        </Text>
      )}

      {items.length === 0 ? (
        <Text size="sm" c="dimmed" className={classes.empty}>
          {t(`recurring.sectionEmpty.${type}`)}
        </Text>
      ) : (
        <ul className={classes.list} aria-labelledby={headingId}>
          {items.map((item) => {
            const phase = recurringPhase(item, currentMonth);
            const archived = phase === 'archived';
            const account = item.account_id ? lookups.accounts.get(item.account_id) : undefined;
            const category = item.category_id
              ? lookups.categories.get(item.category_id)
              : undefined;
            const person = item.counterparty_person_id
              ? lookups.people.get(item.counterparty_person_id)
              : undefined;
            const rule = item.split_rule_id ? lookups.rules.get(item.split_rule_id) : undefined;
            const day = leafDay(item);
            const days = renewsIn.get(item.id);
            return (
              <li
                key={item.id}
                ref={item.id === highlightedId ? scrollToRow : undefined}
                className={classes.row}
                aria-current={item.id === highlightedId || undefined}
                data-dim={phase !== 'active' || undefined}
                data-phase={phase}
              >
                <span
                  className={classes.leaf}
                  data-empty={day === null || undefined}
                  title={day === null ? t('recurring.noDay') : t('recurring.day', { day })}
                >
                  <span className={classes.leafDay}>
                    <VisuallyHidden>{t('recurring.dayShort')} </VisuallyHidden>
                    {day ?? '—'}
                  </span>
                </span>

                <Stack gap={2} className={classes.body}>
                  <Group gap={8} wrap="nowrap">
                    <Text fw={600} truncate>
                      {item.description}
                    </Text>
                    {phaseBadge(phase, item)}
                  </Group>
                  <div className={classes.meta}>
                    {category && <CategoryChip category={category} codeOnly />}
                    {account && <span>{account.name}</span>}
                    {person && (
                      <span>
                        {type === 'income'
                          ? t('recurring.paidBy', { name: person.name })
                          : t('recurring.to', { name: person.name })}
                      </span>
                    )}
                    {rule && <span>{rule.name}</span>}
                    {item.shares.length > 0 && <span>{manualSharesText(item.shares)}</span>}
                    {period(item).map((text) => (
                      <span key={text}>{text}</span>
                    ))}
                    {days !== undefined && phase !== 'archived' && (
                      <Badge size="sm" variant="light" color="orange" radius="sm" tt="none">
                        {renewsInText(days)}
                      </Badge>
                    )}
                  </div>
                </Stack>

                <span className={classes.amount}>{formatMoney(item.amount_cents)}</span>

                {canEdit && (
                  <Group gap={2} wrap="nowrap" className={classes.actions}>
                    {!archived && (
                      <Tooltip label={t('registry.edit', { name: item.description })}>
                        <ActionIcon
                          variant="subtle"
                          color="gray"
                          aria-label={t('registry.edit', { name: item.description })}
                          onClick={() => onEdit(item)}
                        >
                          <IconPencil size={18} aria-hidden="true" />
                        </ActionIcon>
                      </Tooltip>
                    )}
                    {!archived ? (
                      <Tooltip label={t('registry.archive')}>
                        <ActionIcon
                          variant="subtle"
                          color="gray"
                          aria-label={t('registry.archiveItem', { name: item.description })}
                          onClick={() => onArchive(item)}
                        >
                          <IconArchive size={18} aria-hidden="true" />
                        </ActionIcon>
                      </Tooltip>
                    ) : (
                      <Tooltip label={t('registry.restore')}>
                        <ActionIcon
                          variant="subtle"
                          color="gray"
                          aria-label={t('registry.restoreItem', { name: item.description })}
                          loading={busyId === item.id}
                          onClick={() => onRestore(item)}
                        >
                          <IconRestore size={18} aria-hidden="true" />
                        </ActionIcon>
                      </Tooltip>
                    )}
                  </Group>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
