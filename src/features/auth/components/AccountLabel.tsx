import { Avatar } from '@mantine/core';
import type { DeviceAccount } from '../types';
import classes from './AccountLabel.module.css';

/**
 * Uma conta: inicial, nome e e-mail, no menu e em `/entrar` (FE-173). O e-mail separa duas contas da mesma
 * pessoa; aberta sem conexão, ela não o tem (FE-156).
 */
export function AccountLabel({
  account: { display_name, email },
  current = false,
}: {
  account: Pick<DeviceAccount, 'display_name' | 'email'>;
  current?: boolean;
}) {
  return (
    <span className={classes.account}>
      <Avatar name={display_name} color="initials" size={32} aria-hidden="true" />
      <span className={classes.text}>
        <span className={classes.name} data-current={current || undefined}>
          {display_name}
        </span>
        {email && <span className={classes.email}>{email}</span>}
      </span>
    </span>
  );
}
