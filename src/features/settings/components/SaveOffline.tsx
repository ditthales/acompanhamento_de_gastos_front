import { Button, Stack, Switch, Text } from '@mantine/core';
import { useId, useState } from 'react';
import { toast } from '@/components/Toast';
import { clearSaved, isSavingEnabled, setSavingEnabled } from '@/features/offline/storage';
import { t } from '@/i18n/pt-BR';

/** O que fica neste aparelho para consultar sem conexão (FE-156). Só no app instalado. */
export function SaveOffline() {
  const [enabled, setEnabled] = useState(isSavingEnabled);
  const hintId = useId();
  return (
    <Stack gap="sm" align="flex-start" mt="md">
      <Switch
        checked={enabled}
        label={t('install.offline.label')}
        aria-describedby={hintId}
        onChange={(event) => {
          const next = event.currentTarget.checked;
          setEnabled(next);
          void setSavingEnabled(next);
        }}
      />
      <Text size="sm" c="dimmed" id={hintId}>
        {t('install.offline.hint')}
      </Text>
      {enabled && (
        <Button
          variant="default"
          size="xs"
          onClick={() => void clearSaved().then(() => toast.success(t('install.offline.cleared')))}
        >
          {t('install.offline.clear')}
        </Button>
      )}
    </Stack>
  );
}
