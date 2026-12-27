import { ActionIcon, Badge, Button, Group, Menu, Skeleton, Stack, Text } from '@mantine/core';
import { IconArchive, IconDots, IconPlus, IconStar } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { errorMessage } from '@/api/errors';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { toast } from '@/components/Toast';
import { useSession } from '@/features/auth/session';
import type { MeWorkspace } from '@/features/auth/types';
import { SettingsSection } from '@/features/settings/components/SettingsSection';
import { t } from '@/i18n/pt-BR';
import {
  useArchiveWorkspace,
  useRestoreWorkspace,
  useSetDefaultWorkspace,
  useWorkspaces,
} from '../api';
import { switchPath, useOpenWorkspace } from '../switch';
import { CreateWorkspaceDialog } from './CreateWorkspaceDialog';
import { WorkspaceMark } from './WorkspaceMark';
import classes from './WorkspacesSection.module.css';

/** Para onde "Gerenciar espaços" leva: `/configuracoes#espacos`. */
const ANCHOR = 'espacos';

/** "Seus espaços" em `/configuracoes` (FE-140): abrir, criar, escolher o padrão, arquivar e restaurar. */
export function WorkspacesSection({ defaultId }: { defaultId: string | null | undefined }) {
  const list = useWorkspaces();
  const { hash } = useLocation();
  const ref = useRef<HTMLDivElement>(null);
  const { open, confirmDialog } = useOpenWorkspace();
  const [creating, setCreating] = useState(false);
  const [archiving, setArchiving] = useState<MeWorkspace | null>(null);

  const ready = list.data !== undefined;
  useEffect(() => {
    if (ready && hash === `#${ANCHOR}`) ref.current?.scrollIntoView({ block: 'start' });
  }, [ready, hash]);

  let content;
  if (list.data) {
    // Os arquivados por último, na mesma ordem em que o servidor manda.
    const items = [...list.data].sort(
      (a, b) => Number(a.archived_at !== null) - Number(b.archived_at !== null),
    );
    content = (
      <Stack gap="sm" align="flex-start">
        <ul className={classes.list} style={{ width: '100%' }}>
          {items.map((workspace) => (
            <WorkspaceRow
              key={workspace.id}
              workspace={workspace}
              isDefault={workspace.id === defaultId}
              onOpen={() => open(workspace.id)}
              onArchive={() => setArchiving(workspace)}
            />
          ))}
        </ul>
        <Button
          variant="default"
          leftSection={<IconPlus size={16} aria-hidden="true" />}
          onClick={() => setCreating(true)}
        >
          {t('workspaces.create')}
        </Button>
      </Stack>
    );
  } else if (list.isLoadingError) {
    content = (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('workspaces.settings.loadError')} {errorMessage(list.error)}
        </Text>
        <Button variant="default" onClick={() => void list.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  } else {
    content = (
      <Stack gap="md" role="status" aria-label={t('app.loading')}>
        <Skeleton height={44} />
        <Skeleton height={44} />
      </Stack>
    );
  }

  return (
    <div id={ANCHOR} ref={ref} style={{ scrollMarginTop: 'var(--app-shell-header-height, 56px)' }}>
      <SettingsSection
        title={t('workspaces.settings.title')}
        description={t('workspaces.settings.description')}
      >
        {content}
      </SettingsSection>
      <CreateWorkspaceDialog
        opened={creating}
        onClose={() => setCreating(false)}
        onCreated={(workspace) => open(workspace.id)}
      />
      <ArchiveDialog workspace={archiving} onClose={() => setArchiving(null)} />
      {confirmDialog}
    </div>
  );
}

function WorkspaceRow({
  workspace,
  isDefault,
  onOpen,
  onArchive,
}: {
  workspace: MeWorkspace;
  isDefault: boolean;
  onOpen: () => void;
  onArchive: () => void;
}) {
  const { workspaceId } = useSession();
  const restore = useRestoreWorkspace();
  const setDefault = useSetDefaultWorkspace();
  const { id, name, role } = workspace;
  const archived = workspace.archived_at !== null;
  const current = id === workspaceId;
  const canArchive = role === 'owner' && !archived;
  const onError = (error: unknown) => void toast.error(errorMessage(error));

  return (
    <li className={classes.item} aria-label={name} data-archived={archived || undefined}>
      <WorkspaceMark name={name} size={36} />
      <div className={classes.info}>
        <Group gap={6}>
          <Text fw={500} style={{ overflowWrap: 'anywhere' }}>
            {name}
          </Text>
          {current && (
            <Badge variant="light" radius="sm" tt="none" fw={500}>
              {t('workspaces.settings.current')}
            </Badge>
          )}
          {isDefault && !archived && (
            <Badge variant="outline" color="gray" radius="sm" tt="none" fw={500}>
              {t('workspaces.settings.default')}
            </Badge>
          )}
        </Group>
        <Text size="sm" c="dimmed">
          {archived ? t('workspaces.archived') : t(`settings.workspace.roles.${role}`)}
        </Text>
      </div>
      {archived && role === 'owner' && (
        <Button
          size="xs"
          variant="default"
          aria-label={t('workspaces.settings.restoreNamed', { name })}
          loading={restore.isPending}
          onClick={() =>
            restore.mutate(id, {
              onSuccess: () => toast.success(t('workspaces.archivedBanner.restored', { name })),
              onError,
            })
          }
        >
          {t('workspaces.settings.restore')}
        </Button>
      )}
      {!current && (
        <Button
          size="xs"
          variant="default"
          aria-label={t('workspaces.settings.openNamed', { name })}
          onClick={onOpen}
        >
          {t('workspaces.settings.open')}
        </Button>
      )}
      {!archived && (!isDefault || canArchive) && (
        <Menu position="bottom-end" withinPortal>
          <Menu.Target>
            <ActionIcon
              variant="subtle"
              color="gray"
              size="lg"
              loading={setDefault.isPending}
              aria-label={t('workspaces.settings.more', { name })}
            >
              <IconDots size={18} aria-hidden="true" />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            {!isDefault && (
              <Menu.Item
                leftSection={<IconStar size={16} stroke={1.6} aria-hidden="true" />}
                onClick={() =>
                  setDefault.mutate(id, {
                    onSuccess: () => toast.success(t('workspaces.settings.madeDefault', { name })),
                    onError,
                  })
                }
              >
                {t('workspaces.settings.makeDefault')}
              </Menu.Item>
            )}
            {canArchive && (
              <Menu.Item
                leftSection={<IconArchive size={16} stroke={1.6} aria-hidden="true" />}
                onClick={onArchive}
              >
                {t('workspaces.settings.archive')}
              </Menu.Item>
            )}
          </Menu.Dropdown>
        </Menu>
      )}
    </li>
  );
}

/** Arquivar o que está aberto leva ao padrão; arquivar outro só muda a lista. */
function ArchiveDialog({
  workspace,
  onClose,
}: {
  workspace: MeWorkspace | null;
  onClose: () => void;
}) {
  const { workspaceId } = useSession();
  const navigate = useNavigate();
  const archive = useArchiveWorkspace();
  // O nome fica enquanto o diálogo se fecha.
  const [shown, setShown] = useState(workspace);
  if (workspace && workspace !== shown) setShown(workspace);
  const name = shown?.name ?? '';

  const onConfirm = () => {
    if (!workspace) return;
    archive.mutate(workspace.id, {
      onSuccess: ({ fallback }) => {
        onClose();
        if (workspace.id !== workspaceId || !fallback) {
          toast.success(t('workspaces.settings.archivedToast', { name }));
          return;
        }
        toast.success(t('workspaces.settings.archivedAndMoved', { name, fallback: fallback.name }));
        void navigate(switchPath(fallback.id, `/configuracoes#${ANCHOR}`), { replace: true });
      },
      onError: (error) => {
        onClose();
        toast.error(errorMessage(error));
      },
    });
  };

  return (
    <ConfirmDialog
      opened={workspace !== null}
      title={t('workspaces.settings.archiveTitle', { name })}
      message={t('workspaces.settings.archiveMessage')}
      confirmLabel={t('workspaces.settings.archive')}
      danger={false}
      loading={archive.isPending}
      onConfirm={onConfirm}
      onCancel={onClose}
    />
  );
}
