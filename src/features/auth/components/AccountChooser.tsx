import { UnstyledButton } from '@mantine/core';
import { IconChevronRight } from '@tabler/icons-react';
import { Link } from 'react-router';
import { switchAccountPath, type SwitchAccountState } from '../switch-account';
import type { DeviceAccount } from '../types';
import { AccountLabel } from './AccountLabel';
import classes from './AccountChooser.module.css';

/** As contas que continuam logadas neste aparelho, na tela de entrar (FE-173): um toque abre. */
export function AccountChooser({
  accounts,
  label,
  next,
}: {
  accounts: DeviceAccount[];
  label: string;
  next?: string;
}) {
  return (
    <ul className={classes.list} aria-label={label}>
      {accounts.map((account) => (
        <li key={account.id}>
          <UnstyledButton
            component={Link}
            to={switchAccountPath(account.id, next)}
            state={
              { name: account.display_name, email: account.email } satisfies SwitchAccountState
            }
            className={classes.row}
          >
            <AccountLabel account={account} />
            <IconChevronRight size={18} stroke={1.6} className={classes.go} aria-hidden="true" />
          </UnstyledButton>
        </li>
      ))}
    </ul>
  );
}
