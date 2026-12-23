import { Alert, Button, Group, Stack, Text } from '@mantine/core';
import { IconDownload } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { api } from '@/api/client';
import { errorMessage, isApiError } from '@/api/errors';
import { formatCountdown, useCountdown } from '@/features/auth/hooks/useCountdown';
import { useSession } from '@/features/auth/session';
import { t } from '@/i18n/pt-BR';
import { todayIn } from '@/lib/dates';
import { saveFile } from '@/lib/save-file';

type Format = 'csv' | 'json';
const FORMATS: Format[] = ['csv', 'json'];

const formatSize = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.ceil(bytes / 1024)} KB`
    : `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;

/**
 * Baixar os dados do espaço (FE-114, BE-149). O download precisa do `Authorization`, então passa pela
 * memória em vez de ser um link. Só o `owner` pode: quem usa põe dentro de `<Can role="owner">`.
 */
export function ExportData({ compact = false }: { compact?: boolean }) {
  const { workspaceId, user } = useSession();
  const [bytes, setBytes] = useState(0);
  const [saved, setSaved] = useState<string | null>(null);
  const [retryIn, startRetry] = useCountdown();
  const ids = useId();

  const download = useMutation({
    mutationFn: async (format: Format) => {
      const file = await api.download(`/v1/workspaces/${workspaceId}/export`, {
        query: { format },
        onProgress: setBytes,
      });
      const name = file.filename ?? `gastos-${todayIn(user?.timezone)}.${format}`;
      saveFile(file.blob, name);
      return name;
    },
    onMutate: () => {
      setBytes(0);
      setSaved(null);
    },
    onSuccess: setSaved,
    onError: (error) => {
      if (isApiError(error) && error.code === 'RATE_LIMITED') startRetry(error.retryAfter);
    },
  });
  const limited = retryIn > 0;

  const button = (format: Format) => (
    <Button
      key={format}
      variant="default"
      leftSection={<IconDownload size={16} stroke={1.6} aria-hidden="true" />}
      loading={download.isPending && download.variables === format}
      disabled={download.isPending || limited}
      aria-describedby={compact ? undefined : `${ids}-${format}`}
      onClick={() => download.mutate(format)}
    >
      {t(`settings.export.${format}`)}
    </Button>
  );

  return (
    <Stack gap="md">
      {compact ? (
        <Group gap="xs">{FORMATS.map(button)}</Group>
      ) : (
        FORMATS.map((format) => (
          <Stack key={format} gap={6} align="flex-start">
            {button(format)}
            <Text size="sm" c="dimmed" id={`${ids}-${format}`}>
              {t(`settings.export.${format}Hint`)}
            </Text>
          </Stack>
        ))
      )}
      {limited && (
        <Alert color="yellow" role="alert" title={t('settings.export.rateLimited')}>
          <span aria-live="off">
            {t('auth.forgot.retryIn', { time: formatCountdown(retryIn) })}
          </span>
        </Alert>
      )}
      {download.isError &&
        !(isApiError(download.error) && download.error.code === 'RATE_LIMITED') && (
          <Alert color="red" role="alert" title={t('settings.export.failed')}>
            {errorMessage(download.error)}
          </Alert>
        )}
      <Text size="sm" role="status" hidden={!download.isPending && !saved}>
        {download.isPending && t('settings.export.progress')}
        {/* Fora da região viva, para o leitor de tela não ler cada parte que chega. */}
        {download.isPending && bytes > 0 && <span aria-hidden="true"> {formatSize(bytes)}</span>}
        {saved && t('settings.export.saved', { name: saved })}
      </Text>
    </Stack>
  );
}
