import { Alert, Button, Group, Text } from '@mantine/core';
import { IconArchive } from '@tabler/icons-react';
import { errorMessage } from '@/api/errors';
import { toast } from '@/components/Toast';
import { useSession } from '@/features/auth/session';
import { t } from '@/i18n/pt-BR';
import { useRestoreWorkspace } from '../api';

/** Aviso no topo de todas as telas de um espaço arquivado (FE-140), com "Restaurar" para o dono. */
export function ArchivedBanner() {
  const { archived, role, workspaceId } = useSession();
  const restore = useRestoreWorkspace();
  if (!archived || !workspaceId) return null;
  const isOwner = role === 'owner';

  const onRestore = () =>
    restore.mutate(workspaceId, {
      onSuccess: ({ name }) => toast.success(t('workspaces.archivedBanner.restored', { name })),
      onError: (error) => toast.error(errorMessage(error)),
    });

  return (
    <Alert
      role="region"
      aria-label={t('workspaces.archivedBanner.title')}
      color="gray"
      variant="light"
      mb="md"
      icon={<IconArchive size={18} stroke={1.6} aria-hidden="true" />}
    >
      <Group justify="space-between" gap="sm">
        <Text size="sm" maw="60ch">
          <strong>{t('workspaces.archivedBanner.title')}.</strong>{' '}
          {t(isOwner ? 'workspaces.archivedBanner.owner' : 'workspaces.archivedBanner.member')}
        </Text>
        {isOwner && (
          <Button size="xs" variant="default" loading={restore.isPending} onClick={onRestore}>
            {t('workspaces.archivedBanner.restore')}
          </Button>
        )}
      </Group>
    </Alert>
  );
}
