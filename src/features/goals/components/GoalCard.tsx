import { Anchor, Badge, Text } from '@mantine/core';
import { IconCircleCheck } from '@tabler/icons-react';
import { Link, useSearchParams } from 'react-router';
import { ArchiveAction } from '@/components/registry/ArchiveAction';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import { goalForecast, goalState } from '../lib/forecast';
import { goalFormParams, goalPath } from '../lib/links';
import type { Goal } from '../types';
import { GoalBar } from './GoalBar';
import classes from './Goals.module.css';

export interface GoalCardProps {
  goal: Goal;
  canEdit: boolean;
  onArchive: (goal: Goal) => Promise<unknown>;
  onRestore: (goal: Goal) => Promise<unknown>;
}

/**
 * Uma reserva da lista (FE-092): saldo, alvo, barra e a previsão que a API manda. O nome abre a
 * reserva. Arquivar só aparece aqui quando o alvo já foi atingido; antes disso, fica na página dela.
 */
export function GoalCard({ goal, canEdit, onArchive, onRestore }: GoalCardProps) {
  const [params] = useSearchParams();
  const archived = goal.archived_at !== null;
  const state = goalState(goal);
  return (
    <li className={classes.card} data-archived={archived || undefined}>
      <div className={classes.head}>
        <span className={classes.name}>
          {goal.color && (
            <span className={classes.dot} style={{ backgroundColor: goal.color }} aria-hidden />
          )}
          <Link to={goalPath(goal.id)} className={classes.link}>
            {goal.name}
          </Link>
          {archived && (
            <Badge color="gray" variant="light" radius="sm" tt="none">
              {t('goals.archivedBadge')}
            </Badge>
          )}
        </span>
        <span className={classes.amounts}>
          <strong>{formatMoney(goal.balance_cents)}</strong>{' '}
          {goal.target_cents !== null && (
            <span className={classes.target}>
              {t('goals.ofTarget', { target: formatMoney(goal.target_cents) })}
            </span>
          )}
        </span>
      </div>

      <GoalBar goal={goal} />

      <div className={classes.foot}>
        {!archived && (
          <span className={classes.forecast} data-state={state}>
            {state === 'reached' && <IconCircleCheck size={18} aria-hidden="true" />}
            {goalForecast(goal)}
          </span>
        )}
        {archived && (
          <Text size="sm" c="dimmed">
            {t('goals.archivedNote')}
          </Text>
        )}
        {canEdit && !archived && state === 'unplanned' && (
          <Anchor
            component={Link}
            to={{ search: goalFormParams(params, goal.id).toString() }}
            size="sm"
            className={classes.action}
            aria-label={t('goals.setContributionFor', { name: goal.name })}
          >
            {t('goals.setContribution')}
          </Anchor>
        )}
        {canEdit && (archived || state === 'reached') && (
          <span className={classes.action}>
            <ArchiveAction
              labelled
              name={goal.name}
              archived={archived}
              onArchive={() => onArchive(goal)}
              onRestore={() => onRestore(goal)}
              message={t('goals.archiveBody')}
            />
          </span>
        )}
      </div>
    </li>
  );
}
