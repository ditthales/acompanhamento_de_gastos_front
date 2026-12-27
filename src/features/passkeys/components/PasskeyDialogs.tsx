import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, Group, Modal, PasswordInput, Stack, Text, TextInput } from '@mantine/core';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { errorMessage, isApiError, type ErrorMessageOverrides } from '@/api/errors';
import { toast } from '@/components/Toast';
import { t } from '@/i18n/pt-BR';
import { useCreatePasskey, useRenamePasskey } from '../hooks/usePasskeys';
import { alreadyHere, wasDismissed } from '../lib/ceremony';
import { deviceName, maker } from '../lib/device';
import {
  createPasskeySchema,
  renamePasskeySchema,
  type CreatePasskeyValues,
  type RenamePasskeyValues,
} from '../schemas';
import type { Passkey } from '../types';

const createErrors: ErrorMessageOverrides = {
  codes: {
    INVALID_PASSKEY: t('passkeys.create.failed'),
    CONFLICT: t('passkeys.create.alreadyHere'),
  },
  issues: { too_many_passkeys: t('passkeys.create.tooMany') },
};

/** Criar a chave deste aparelho (FE-160). Pede a senha: quem pegou o app aberto não cria uma para si. */
export function CreatePasskeyDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated?: () => void;
}) {
  const create = useCreatePasskey();
  const [visible, setVisible] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const passwordErrorId = useId();
  const {
    register,
    handleSubmit,
    setError,
    setFocus,
    formState: { errors },
  } = useForm<CreatePasskeyValues>({
    resolver: zodResolver(createPasskeySchema),
    defaultValues: { password: '', name: deviceName() ?? t('passkeys.create.defaultName') },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await create.mutateAsync(values);
      toast.success(t('passkeys.create.done'));
      onCreated?.();
      onClose();
    } catch (error) {
      if (wasDismissed(error)) return;
      if (isApiError(error) && error.code === 'INVALID_CREDENTIALS') {
        setError('password', { type: 'server', message: t('settings.password.wrongCurrent') });
        setFocus('password');
        return;
      }
      setFormError(
        alreadyHere(error)
          ? t('passkeys.create.alreadyHere')
          : isApiError(error)
            ? errorMessage(error, createErrors)
            : t('passkeys.create.failed'),
      );
    }
  });

  return (
    <Modal
      opened
      onClose={() => !create.isPending && onClose()}
      title={t(`passkeys.title.${maker()}`)}
      closeButtonProps={{ 'aria-label': t('actions.close') }}
      centered
    >
      <form method="post" noValidate onSubmit={(event) => void onSubmit(event)}>
        <Stack gap="md">
          <Text size="sm">{t('passkeys.create.intro')}</Text>
          {formError && (
            <Alert color="red" role="alert">
              {formError}
            </Alert>
          )}
          <PasswordInput
            label={t('settings.password.current')}
            autoComplete="current-password"
            required
            data-autofocus
            visible={visible}
            onVisibilityChange={setVisible}
            visibilityToggleFocusable
            visibilityToggleButtonProps={{
              'aria-label': t('settings.password.show'),
              'aria-pressed': visible,
            }}
            aria-invalid={Boolean(errors.password) || undefined}
            aria-describedby={errors.password ? passwordErrorId : undefined}
            errorProps={{ id: passwordErrorId }}
            error={errors.password?.message}
            {...register('password')}
          />
          <TextInput
            label={t('passkeys.create.name')}
            description={t('passkeys.create.nameHint')}
            required
            maxLength={60}
            autoComplete="off"
            error={errors.name?.message}
            {...register('name')}
          />
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose} disabled={create.isPending}>
              {t('actions.cancel')}
            </Button>
            <Button type="submit" loading={create.isPending}>
              {t('passkeys.create.submit')}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

export function RenamePasskeyDialog({
  passkey,
  onClose,
}: {
  passkey: Passkey;
  onClose: () => void;
}) {
  const rename = useRenamePasskey();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<RenamePasskeyValues>({
    resolver: zodResolver(renamePasskeySchema),
    defaultValues: { name: passkey.name },
  });
  const onSubmit = handleSubmit(async ({ name }) => {
    setFormError(null);
    try {
      await rename.mutateAsync({ id: passkey.id, name });
      onClose();
    } catch (error) {
      setFormError(errorMessage(error));
    }
  });
  return (
    <Modal
      opened
      onClose={onClose}
      title={t('passkeys.rename.title')}
      closeButtonProps={{ 'aria-label': t('actions.close') }}
      centered
    >
      <form noValidate onSubmit={(event) => void onSubmit(event)}>
        <Stack gap="md">
          {formError && (
            <Alert color="red" role="alert">
              {formError}
            </Alert>
          )}
          <TextInput
            label={t('passkeys.create.name')}
            required
            maxLength={60}
            autoComplete="off"
            data-autofocus
            error={errors.name?.message}
            {...register('name')}
          />
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose} disabled={rename.isPending}>
              {t('actions.cancel')}
            </Button>
            <Button type="submit" loading={rename.isPending}>
              {t('passkeys.rename.submit')}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
