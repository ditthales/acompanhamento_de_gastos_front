import { Alert, Button, Group, Stack, Text } from '@mantine/core';
import { useEffect, useRef } from 'react';
import { t } from '@/i18n/pt-BR';
import { CopyField } from './CopyField';

/** O token recém-criado, na única vez em que ele aparece, com o endereço do servidor. */
export function TokenReveal({
  token,
  serverUrl,
  onCopied,
  onClose,
}: {
  token: string;
  serverUrl: string;
  onCopied: () => void;
  onClose: () => void;
}) {
  const notice = useRef<HTMLDivElement>(null);
  // O formulário saiu do lugar com o foco dentro: ele vem para o aviso, e o leitor de tela o lê.
  useEffect(() => notice.current?.focus(), []);

  return (
    <Stack gap="md">
      <Alert ref={notice} color="yellow" tabIndex={-1} role="note">
        {t('agents.token.once')}
      </Alert>
      <CopyField label={t('agents.token.value')} value={token} onCopied={onCopied} />
      <CopyField label={t('agents.token.address')} value={serverUrl} />
      <Text size="sm" c="dimmed">
        {t('agents.token.usage')}
      </Text>
      <Group justify="flex-end">
        <Button onClick={onClose}>{t('agents.token.done')}</Button>
      </Group>
    </Stack>
  );
}
