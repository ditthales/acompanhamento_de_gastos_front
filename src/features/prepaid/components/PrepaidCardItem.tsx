import { ActionIcon, Badge, Tooltip } from '@mantine/core';
import { IconPencil } from '@tabler/icons-react';
import { Link, useSearchParams } from 'react-router';
import { ArchiveAction } from '@/components/registry/ArchiveAction';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import { prepaidFormParams } from '../lib/links';
import { prepaidStatus } from '../lib/status';
import type { PrepaidCard } from '../types';
import classes from './Prepaid.module.css';

export interface PrepaidCardItemProps {
  card: PrepaidCard;
  canEdit: boolean;
  onArchive: (card: PrepaidCard) => Promise<unknown>;
  onRestore: (card: PrepaidCard) => Promise<unknown>;
}

/** Um cartão da lista (FE-165). A ordem da leitura é nome, saldo e situação. */
export function PrepaidCardItem({ card, canEdit, onArchive, onRestore }: PrepaidCardItemProps) {
  const [params] = useSearchParams();
  const archived = card.archived_at !== null;
  const status = prepaidStatus(card);
  return (
    <li className={classes.card} data-archived={archived || undefined}>
      <div className={classes.body}>
        <span className={classes.name}>
          <span
            className={classes.plastic}
            style={card.color ? { backgroundColor: card.color } : undefined}
            aria-hidden
          />
          <span>
            {card.name}
            {archived && (
              <Badge color="gray" variant="light" radius="sm" tt="none" ml={8}>
                {t('registry.archived')}
              </Badge>
            )}
          </span>
        </span>
        <strong className={classes.balance}>{formatMoney(card.balance_cents)}</strong>
        {status && (
          <span className={classes.status} data-tone={status.tone}>
            {status.text}
          </span>
        )}
      </div>
      {canEdit && (
        <div className={classes.actions}>
          {!archived && (
            <Tooltip label={t('prepaid.edit')}>
              <ActionIcon
                component={Link}
                to={{ search: prepaidFormParams(params, card.id).toString() }}
                variant="subtle"
                color="gray"
                aria-label={t('registry.edit', { name: card.name })}
              >
                <IconPencil size={18} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
          )}
          <ArchiveAction
            name={card.name}
            archived={archived}
            onArchive={() => onArchive(card)}
            onRestore={() => onRestore(card)}
            message={t('prepaid.archiveBody')}
          />
        </div>
      )}
    </li>
  );
}
