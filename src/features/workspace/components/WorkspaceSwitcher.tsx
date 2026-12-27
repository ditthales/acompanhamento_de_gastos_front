import { Menu, Text, UnstyledButton } from '@mantine/core';
import {
  IconArchive,
  IconCheck,
  IconEye,
  IconPlus,
  IconSelector,
  IconSettings,
} from '@tabler/icons-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { useSession } from '@/features/auth/session';
import { useIsDemo } from '@/features/demo/use-is-demo';
import { t } from '@/i18n/pt-BR';
import { useWorkspace } from '../api';
import { useOpenWorkspace } from '../switch';
import { CreateWorkspaceDialog } from './CreateWorkspaceDialog';
import { WorkspaceMark } from './WorkspaceMark';
import classes from './WorkspaceSwitcher.module.css';

/**
 * Com um espaço só, em que a pessoa pode tudo, o cabeçalho não muda (FE-140). Aparece com dois ou mais,
 * ou quando há o que avisar: só leitura, ou arquivado.
 */
export function useShowsSwitcher(): boolean {
  const { workspaces, role, archived } = useSession();
  return workspaces.length > 1 || role === 'viewer' || archived === true;
}

/** Em que espaço se está, e o menu para trocar, criar e gerenciar. */
export function WorkspaceSwitcher() {
  const { workspaceId, workspaces, role, archived } = useSession();
  const isDemo = useIsDemo();
  const detail = useWorkspace();
  const { open, confirmDialog } = useOpenWorkspace();
  const [creating, setCreating] = useState(false);

  // O arquivado não está na lista da sessão: o nome vem do detalhe.
  const name = workspaces.find((w) => w.id === workspaceId)?.name ?? detail.data?.name;
  if (!name) return null;
  const state = archived ? 'archived' : role === 'viewer' ? 'readOnly' : null;

  return (
    <>
      <Menu position="bottom-start" width={280} withinPortal>
        <Menu.Target>
          <UnstyledButton
            className={classes.target}
            aria-label={
              t('workspaces.switcher', { name }) + (state ? `. ${t(`workspaces.${state}`)}` : '')
            }
          >
            <WorkspaceMark name={name} />
            <span className={classes.text}>
              <span className={classes.name}>{name}</span>
              {state && (
                <span className={classes.state}>
                  {archived ? (
                    <IconArchive size={13} stroke={1.8} aria-hidden="true" />
                  ) : (
                    <IconEye size={13} stroke={1.8} aria-hidden="true" />
                  )}
                  {t(`workspaces.${state}`)}
                </span>
              )}
            </span>
            <IconSelector size={16} stroke={1.8} className={classes.chevron} aria-hidden="true" />
          </UnstyledButton>
        </Menu.Target>
        <Menu.Dropdown mah="70dvh" style={{ overflowY: 'auto' }}>
          {/* `role="group"`: dentro de `role="menu"` só cabem itens e grupos (axe). */}
          <div role="group" aria-label={t('workspaces.list')}>
            {workspaces.map((w) => {
              const current = w.id === workspaceId;
              return (
                <Menu.Item
                  key={w.id}
                  aria-current={current || undefined}
                  leftSection={<WorkspaceMark name={w.name} size={24} />}
                  rightSection={current && <IconCheck size={16} stroke={2} aria-hidden="true" />}
                  onClick={() => !current && open(w.id)}
                >
                  <Text size="sm" fw={current ? 600 : undefined} lineClamp={1}>
                    {w.name}
                  </Text>
                  {w.role === 'viewer' && (
                    <Text size="xs" c="dimmed">
                      {t('workspaces.readOnly')}
                    </Text>
                  )}
                </Menu.Item>
              );
            })}
          </div>
          {!isDemo && (
            <>
              <Menu.Divider />
              <Menu.Item
                leftSection={<IconPlus size={16} stroke={1.6} aria-hidden="true" />}
                onClick={() => setCreating(true)}
              >
                {t('workspaces.create')}
              </Menu.Item>
              <Menu.Item
                component={Link}
                to="/configuracoes#espacos"
                leftSection={<IconSettings size={16} stroke={1.6} aria-hidden="true" />}
              >
                {t('workspaces.manage')}
              </Menu.Item>
            </>
          )}
        </Menu.Dropdown>
      </Menu>
      <CreateWorkspaceDialog
        opened={creating}
        onClose={() => setCreating(false)}
        onCreated={(workspace) => open(workspace.id)}
      />
      {confirmDialog}
    </>
  );
}
