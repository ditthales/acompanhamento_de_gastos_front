import { Avatar, Menu, Text, UnstyledButton } from '@mantine/core';
import {
  IconCheck,
  IconLogout,
  IconRefresh,
  IconSettings,
  IconUserPlus,
  IconUsersMinus,
} from '@tabler/icons-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { AccountLabel } from '@/features/auth/components/AccountLabel';
import { useDeviceAccounts } from '@/features/auth/hooks/useDeviceAccounts';
import { useSignOut } from '@/features/auth/hooks/useSignOut';
import { useSession } from '@/features/auth/session';
import {
  addAccountPath,
  firstName,
  MAX_ACCOUNTS,
  useOpenAccount,
} from '@/features/auth/switch-account';
import { t } from '@/i18n/pt-BR';
import { useOffline } from '@/lib/useOffline';
import classes from './UserMenu.module.css';

const icon = { size: 16, stroke: 1.6, 'aria-hidden': true } as const;

/**
 * Menu da inicial, no cabeçalho (FE-012). Com mais de uma conta neste aparelho, é por onde se troca (FE-173):
 * a aberta vem primeiro, marcada, e tocar em outra abre. `onRefresh`: "Atualizar", para a moldura que não tem
 * o menu "Mais". Sair leva para `/entrar` pelo guarda, mesmo se a API falhar.
 */
export function UserMenu({ onRefresh }: { onRefresh?: () => Promise<void> } = {}) {
  const { user, serverDown } = useSession();
  const { signOut, dialog } = useSignOut();
  const { open, confirmDialog } = useOpenAccount();
  const accounts = useDeviceAccounts();
  const offline = useOffline() || serverDown === true;
  const [leavingAll, setLeavingAll] = useState(false);
  if (!user) return null;

  const others = (accounts.data ?? []).filter(({ id }) => id !== user.id);
  const several = others.length > 0;
  const name = user.display_name;

  return (
    <>
      {dialog}
      {confirmDialog}
      <ConfirmDialog
        opened={leavingAll}
        title={t('accountsHere.signOutAll.title')}
        message={t('accountsHere.signOutAll.message', { count: others.length + 1 })}
        confirmLabel={t('accountsHere.signOutAll.confirm')}
        onCancel={() => setLeavingAll(false)}
        onConfirm={() => {
          setLeavingAll(false);
          void signOut({ allAccounts: true });
        }}
      />
      <Menu
        position="bottom-end"
        withinPortal
        width={288}
        // Quem entrou ou saiu em outra aba, desde que esta abriu.
        onOpen={() => void accounts.refetch()}
      >
        <Menu.Target>
          <UnstyledButton
            className={classes.target}
            aria-label={t(several ? 'userMenu.labelSwitch' : 'userMenu.label', { name })}
          >
            <Avatar name={name} color="initials" size={36} />
          </UnstyledButton>
        </Menu.Target>
        <Menu.Dropdown className={classes.dropdown}>
          {several ? (
            // `role="group"`: dentro de `role="menu"` só cabem itens e grupos (axe).
            <div role="group" aria-label={t('accountsHere.title')}>
              <Menu.Item
                className={classes.account}
                aria-current="true"
                rightSection={<IconCheck size={16} stroke={2} aria-hidden="true" />}
              >
                <AccountLabel account={user} current />
              </Menu.Item>
              {others.map((account) => (
                <Menu.Item
                  key={account.id}
                  className={classes.account}
                  onClick={() => open(account)}
                >
                  <AccountLabel account={account} />
                </Menu.Item>
              ))}
            </div>
          ) : (
            <div role="group" aria-label={name} className={classes.single}>
              <AccountLabel account={user} current />
            </div>
          )}
          {several && others.length + 1 >= MAX_ACCOUNTS ? (
            <Text role="group" size="xs" c="dimmed" className={classes.limit}>
              {t('accountsHere.limit', { count: MAX_ACCOUNTS })}
            </Text>
          ) : (
            <Menu.Item
              component={Link}
              to={addAccountPath()}
              disabled={offline}
              className={classes.item}
              leftSection={<IconUserPlus {...icon} />}
            >
              {t('accountsHere.add')}
            </Menu.Item>
          )}
          <Menu.Divider />
          {onRefresh && (
            <Menu.Item
              hiddenFrom="sm"
              className={classes.item}
              onClick={() => void onRefresh()}
              leftSection={<IconRefresh {...icon} />}
            >
              {t('refresh.action')}
            </Menu.Item>
          )}
          <Menu.Item
            component={Link}
            to="/configuracoes"
            className={classes.item}
            leftSection={<IconSettings {...icon} />}
          >
            {t('userMenu.settings')}
          </Menu.Item>
          <Menu.Item
            color="red"
            className={classes.item}
            onClick={() => void signOut()}
            leftSection={<IconLogout {...icon} />}
          >
            {several ? t('userMenu.signOutOf', { name: firstName(name) }) : t('userMenu.signOut')}
          </Menu.Item>
          {several && (
            <Menu.Item
              color="red"
              className={classes.item}
              onClick={() => setLeavingAll(true)}
              leftSection={<IconUsersMinus {...icon} />}
            >
              {t('accountsHere.signOutAll.action')}
            </Menu.Item>
          )}
        </Menu.Dropdown>
      </Menu>
    </>
  );
}
