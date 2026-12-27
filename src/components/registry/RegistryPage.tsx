import { Button, CloseButton, Group, Stack, Switch, Text, TextInput, Title } from '@mantine/core';
import { IconPlus, IconSearch } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import { useCan } from '@/features/auth/guards';
import { t } from '@/i18n/pt-BR';

export interface RegistryPageProps {
  title: string;
  description: ReactNode;
  search: string;
  onSearch: (value: string) => void;
  showArchived: boolean;
  onShowArchived: (value: boolean) => void;
  /** Texto do botão "Novo" (ex.: "Nova conta"). Só aparece para `editor` ou acima. */
  newLabel: string;
  onNew: () => void;
  children: ReactNode;
}

/**
 * Moldura comum das telas de cadastro (FE-020 a FE-024): título e explicação, busca, alternador
 * "Mostrar arquivados" e o botão "Novo". `viewer` vê tudo, sem o botão e com um aviso.
 */
export function RegistryPage({
  title,
  description,
  search,
  onSearch,
  showArchived,
  onShowArchived,
  newLabel,
  onNew,
  children,
}: RegistryPageProps) {
  const canEdit = useCan('editor');
  // Sem conexão, o aviso é a faixa do topo.
  const mayEdit = useCan('editor', { evenOffline: true });
  return (
    <Stack gap="lg" maw={760}>
      <Group justify="space-between" align="flex-start" gap="md">
        <Stack gap={4} style={{ flex: '1 1 320px' }}>
          <Title order={1} size="h2">
            {title}
          </Title>
          <Text c="dimmed" size="sm" maw={560}>
            {description}
          </Text>
        </Stack>
        {canEdit && (
          <Button leftSection={<IconPlus size={18} aria-hidden="true" />} onClick={onNew}>
            {newLabel}
          </Button>
        )}
      </Group>

      {!mayEdit && (
        <Text size="sm" c="dimmed">
          {t('registry.readOnly')}
        </Text>
      )}

      <Group gap="md" align="center">
        <TextInput
          type="search"
          aria-label={t('registry.search')}
          placeholder={t('registry.search')}
          leftSection={<IconSearch size={16} aria-hidden="true" />}
          rightSection={
            search ? (
              <CloseButton size="sm" aria-label={t('actions.clear')} onClick={() => onSearch('')} />
            ) : undefined
          }
          value={search}
          onChange={(event) => onSearch(event.currentTarget.value)}
          style={{ flex: '1 1 220px' }}
          maw={360}
        />
        <Switch
          label={t('registry.showArchived')}
          checked={showArchived}
          onChange={(event) => onShowArchived(event.currentTarget.checked)}
        />
      </Group>

      {children}
    </Stack>
  );
}
