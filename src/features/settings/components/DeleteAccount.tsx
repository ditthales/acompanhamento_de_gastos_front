import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, Group, List, Modal, PasswordInput, Stack, Text } from '@mantine/core';
import { IconTrash } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { api } from '@/api/client';
import { errorMessage, isApiError, type ApiError } from '@/api/errors';
import { Can } from '@/features/auth/guards';
import { formatCountdown, useCountdown } from '@/features/auth/hooks/useCountdown';
import { deleteMeSchema, type DeleteMeBody } from '@/features/auth/schemas';
import { useSession } from '@/features/auth/session';
import { t } from '@/i18n/pt-BR';
import { addDays, todayIn } from '@/lib/dates';
import type { AccountDeletedState } from '../pages/AccountDeletedPage';
import { ExportData } from './ExportData';

/** Prazo em que o servidor ainda consegue desfazer (BE-150). */
const GRACE_DAYS = 30;

/** Os espaços que ficariam sem dono, com o nome de cada um em `details` (`409 LAST_OWNER`). */
function lastOwnerMessage(error: ApiError): string {
  const names = error.details
    .map((detail) => ('name' in detail && typeof detail.name === 'string' ? detail.name : ''))
    .filter(Boolean);
  return t('settings.delete.lastOwner', { names: names.join(', ') });
}

/** "Excluir minha conta" (FE-114): explica, oferece os dados, pede a senha e leva à despedida. */
export function DeleteAccount() {
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Button
        variant="outline"
        color="red"
        leftSection={<IconTrash size={16} stroke={1.6} aria-hidden="true" />}
        onClick={() => setOpened(true)}
      >
        {t('settings.delete.action')}
      </Button>
      <Modal
        opened={opened}
        onClose={() => !busy && setOpened(false)}
        title={t('settings.delete.confirmTitle')}
        centered
        closeOnClickOutside={false}
        closeOnEscape={!busy}
        withCloseButton={false}
      >
        <DeleteForm onCancel={() => setOpened(false)} onBusy={setBusy} />
      </Modal>
    </>
  );
}

function DeleteForm({
  onCancel,
  onBusy,
}: {
  onCancel: () => void;
  onBusy: (busy: boolean) => void;
}) {
  const session = useSession();
  const navigate = useNavigate();
  const errorId = useId();
  const [visible, setVisible] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [retryIn, startRetry] = useCountdown();
  const remove = useMutation({
    mutationFn: (body: DeleteMeBody) => api.delete('/v1/me', { body }),
  });
  const {
    register,
    handleSubmit,
    setError,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<DeleteMeBody>({
    resolver: zodResolver(deleteMeSchema),
    defaultValues: { password: '' },
  });

  const onSubmit = handleSubmit(async (body) => {
    setFormError(null);
    onBusy(true);
    try {
      await remove.mutateAsync(body);
    } catch (error) {
      onBusy(false);
      if (!isApiError(error)) return setFormError(errorMessage(error));
      if (error.code === 'INVALID_CREDENTIALS') {
        setError('password', { type: 'server', message: t('settings.delete.wrongPassword') });
        setFocus('password');
        return;
      }
      if (error.code === 'RATE_LIMITED') return startRetry(error.retryAfter);
      setFormError(error.code === 'LAST_OWNER' ? lastOwnerMessage(error) : errorMessage(error));
      return;
    }
    // A despedida limpa a sessão ao aparecer. Antes disso, o guarda desta tela levaria a `/entrar`.
    await navigate('/conta-excluida', {
      replace: true,
      state: {
        until: addDays(todayIn(session.user?.timezone), GRACE_DAYS),
        userId: session.user?.id ?? null,
      } satisfies AccountDeletedState,
    });
  });

  return (
    <form
      method="post"
      noValidate
      aria-label={t('settings.delete.confirmTitle')}
      onSubmit={(event) => void onSubmit(event)}
    >
      <Stack gap="md">
        <List size="sm" spacing={4}>
          <List.Item>{t('settings.delete.now')}</List.Item>
          <List.Item>{t('settings.delete.later')}</List.Item>
        </List>
        <Can role="owner" evenArchived>
          <Stack gap="xs">
            <Text size="sm">{t('settings.delete.exportFirst')}</Text>
            <ExportData compact />
          </Stack>
        </Can>
        {retryIn > 0 && (
          <Alert color="yellow" role="alert" title={t('settings.delete.rateLimited')}>
            <span aria-live="off">
              {t('auth.forgot.retryIn', { time: formatCountdown(retryIn) })}
            </span>
          </Alert>
        )}
        {formError && (
          <Alert color="red" role="alert">
            {formError}
          </Alert>
        )}
        {/* Para o gerenciador de senhas saber de qual conta é a senha. */}
        <input
          type="email"
          autoComplete="username"
          value={session.user?.email ?? ''}
          readOnly
          hidden
        />
        <PasswordInput
          label={t('settings.delete.password')}
          autoComplete="current-password"
          required
          visible={visible}
          onVisibilityChange={setVisible}
          visibilityToggleFocusable
          visibilityToggleButtonProps={{
            'aria-label': t('settings.password.show'),
            'aria-pressed': visible,
          }}
          aria-invalid={Boolean(errors.password) || undefined}
          aria-describedby={errors.password ? errorId : undefined}
          errorProps={{ id: errorId }}
          error={errors.password?.message}
          {...register('password')}
        />
        <Group justify="flex-end">
          <Button variant="default" onClick={onCancel} disabled={isSubmitting} data-autofocus>
            {t('actions.cancel')}
          </Button>
          <Button
            type="submit"
            color="red"
            loading={isSubmitting}
            disabled={isSubmitting || retryIn > 0}
          >
            {t('settings.delete.action')}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
