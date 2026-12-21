import { UnstyledButton } from '@mantine/core';
import { IconChevronDown } from '@tabler/icons-react';
import { useId, useState } from 'react';
import { CycleBadge } from '@/components/CycleBadge';
import { MoneyText } from '@/components/MoneyText';
import type { PersonBalances } from '@/features/settlements/types';
import { t } from '@/i18n/pt-BR';
import type { CycleBadgeKind } from '@/lib/dates';
import { absMoney, balanceDirection } from '../balance';
import classes from './CycleBalance.module.css';
import { CycleBalanceDetail } from './CycleBalanceDetail';

export interface CycleBalanceRowProps {
  person: PersonBalances['person'];
  cycle: PersonBalances['cycles'][number];
  badge: CycleBadgeKind;
  canEdit: boolean;
}

/**
 * Um ciclo do extrato (FE-070): devido, pago e o que sobrou, na ordem da conta. A linha inteira
 * abre o detalhe, que só é buscado aí. Saldo em aberto ganha o filete na cor de quem deve.
 */
export function CycleBalanceRow({ person, cycle, badge, canEdit }: CycleBalanceRowProps) {
  const [open, setOpen] = useState(false);
  const detailId = useId();
  const direction = balanceDirection(cycle.balance_cents);

  return (
    <li className={classes.cycle} data-direction={direction}>
      <h2 className={classes.heading}>
        <UnstyledButton
          className={classes.summary}
          aria-expanded={open}
          aria-controls={open ? detailId : undefined}
          onClick={() => setOpen((v) => !v)}
        >
          <IconChevronDown
            className={classes.chevron}
            data-open={open || undefined}
            size={18}
            aria-hidden="true"
          />
          <span className={classes.label}>
            {cycle.label} <CycleBadge kind={badge} />
          </span>
          <span className={classes.figure}>
            <span className={classes.figureLabel}>{t('people.statement.owed')} </span>
            <MoneyText cents={cycle.owed_cents} />
          </span>{' '}
          <span className={classes.figure}>
            <span className={classes.figureLabel}>{t('people.statement.settled')} </span>
            <MoneyText cents={cycle.settled_cents} />
          </span>{' '}
          <span className={classes.figure} data-balance>
            <span className={classes.figureLabel}>{t(`people.balance.${direction}`)} </span>
            <span className={classes.balance}>{absMoney(cycle.balance_cents)}</span>
          </span>
        </UnstyledButton>
      </h2>
      {open && (
        <div id={detailId} className={classes.detail}>
          <CycleBalanceDetail person={person} cycle={cycle} canEdit={canEdit} />
        </div>
      )}
    </li>
  );
}
