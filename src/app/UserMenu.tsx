import { Avatar, Menu, Text, UnstyledButton } from '@mantine/core';
import { IconLogout, IconRefresh, IconSettings } from '@tabler/icons-react';
import { Link } from 'react-router';
import { useSignOut } from '@/features/auth/hooks/useSignOut';
import { useSession } from '@/features/auth/session';
import { t } from '@/i18n/pt-BR';

/**
 * Menu do usuário no cabeçalho (FE-012): avatar com as iniciais; ao abrir, nome e e-mail,
 * Configurações e Sair. `onRefresh`: "Atualizar", para a moldura que não tem o menu "Mais". Sair leva para `/entrar` pelo guarda, mesmo se a API falhar.
 */
export function UserMenu({ onRefresh }: { onRefresh?: () => Promise<void> } = {}) {
  const { user } = useSession();
  const { signOut, dialog } = useSignOut();
  if (!user) return null;

  return (
    <>
      {dialog}
      <Menu position="bottom-end" withinPortal width={240}>
        <Menu.Target>
          <UnstyledButton
            aria-label={t('userMenu.label', { name: user.display_name })}
            style={{ borderRadius: '50%', flexShrink: 0 }}
          >
            <Avatar name={user.display_name} color="initials" size={36} />
          </UnstyledButton>
        </Menu.Target>
        <Menu.Dropdown>
          {/* `role="group"`: dentro de `role="menu"` só cabem itens e grupos (axe). */}
          <div role="group" aria-label={user.display_name} style={{ padding: '6px 12px 8px' }}>
            <Text size="sm" fw={600} truncate>
              {user.display_name}
            </Text>
            {/* Aberto sem conexão, o e-mail não fica guardado (FE-156). */}
            {user.email && (
              <Text size="xs" c="dimmed" truncate>
                {user.email}
              </Text>
            )}
          </div>
          <Menu.Divider />
          {onRefresh && (
            <Menu.Item
              hiddenFrom="sm"
              onClick={() => void onRefresh()}
              leftSection={<IconRefresh size={16} stroke={1.6} aria-hidden="true" />}
            >
              {t('refresh.action')}
            </Menu.Item>
          )}
          <Menu.Item
            component={Link}
            to="/configuracoes"
            leftSection={<IconSettings size={16} stroke={1.6} aria-hidden="true" />}
          >
            {t('userMenu.settings')}
          </Menu.Item>
          <Menu.Item
            color="red"
            onClick={() => void signOut()}
            leftSection={<IconLogout size={16} stroke={1.6} aria-hidden="true" />}
          >
            {t('userMenu.signOut')}
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    </>
  );
}
