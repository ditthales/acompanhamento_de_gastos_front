import { Anchor, Badge, Button } from '@mantine/core';
import { Link, useSearchParams } from 'react-router';
import { ArchiveAction } from '@/components/registry/ArchiveAction';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import { prepaidActionParams, prepaidPath } from '../lib/links';
import { prepaidStatus } from '../lib/status';
import type { PrepaidCard } from '../types';
import classes from './Prepaid.module.css';

export interface PrepaidCardItemProps {
  card: PrepaidCard;
  canEdit: boolean;
  onArchive: (card: PrepaidCard) => Promise<unknown>;
  onRestore: (card: PrepaidCard) => Promise<unknown>;
}

/**
 * Um cartão da lista (FE-165). A ordem da leitura é nome, saldo e situação. O cartão inteiro abre a
 * página dele; "Gastei" fica por cima, porque é o que se faz na fila do restaurante (FE-166).
 */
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
            <Link to={prepaidPath(card.id)} className={classes.link}>
              {card.name}
            </Link>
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
        {canEdit && card.overdue_topup_on && (
          <Anchor
            component={Link}
            to={{ search: prepaidActionParams(params, 'recarga', card.id).toString() }}
            size="sm"
            className={classes.above}
            aria-label={t('prepaid.movement.registerTopupFor', { name: card.name })}
          >
            {t('prepaid.movement.registerTopup')}
          </Anchor>
        )}
      </div>
      {canEdit && (
        <div className={classes.actions}>
          {archived ? (
            <ArchiveAction
              name={card.name}
              archived
              onArchive={() => onArchive(card)}
              onRestore={() => onRestore(card)}
            />
          ) : (
            <Button
              component={Link}
              to={{ search: prepaidActionParams(params, 'gastei', card.id).toString() }}
              variant="default"
              aria-label={t('prepaid.movement.spendIn', { name: card.name })}
            >
              {t('prepaid.movement.spendAction')}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}
