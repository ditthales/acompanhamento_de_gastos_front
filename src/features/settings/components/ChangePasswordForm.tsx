import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, PasswordInput, Stack } from '@mantine/core';
import { useId, useState } from 'react';
import { useForm, type FieldErrors } from 'react-hook-form';
import { errorMessage, isApiError } from '@/api/errors';
import { toast } from '@/components/Toast';
import { t } from '@/i18n/pt-BR';
import { useUnsavedForm } from '@/lib/unsaved';
import { useUpdateMe } from '../hooks/useUpdateMe';
import { changePasswordSchema, type ChangePasswordValues } from '../schemas';

type Field = keyof ChangePasswordValues;

/**
 * Trocar senha (FE-013): `PATCH /v1/me` com `current_password` e `new_password` juntos (BE-016).
 * A confirmação fica no cliente: diferente, nada é enviado. `401 INVALID_CREDENTIALS` marca o
 * campo "Senha atual" (o cliente só renova a sessão em `TOKEN_EXPIRED`, então o erro chega aqui).
 * O backend encerra as outras sessões e mantém esta.
 */
export function ChangePasswordForm() {
  const update = useUpdateMe();
  const [visible, setVisible] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const ids = useId();

  const {
    register,
    handleSubmit,
    reset,
    setError,
    setFocus,
    formState: { errors, isDirty },
  } = useForm<ChangePasswordValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { current_password: '', new_password: '', confirm: '' },
  });

  useUnsavedForm(isDirty);

  const onSubmit = handleSubmit(async ({ current_password, new_password }) => {
    setFormError(null);
    try {
      await update.mutateAsync({ current_password, new_password });
      reset();
      toast.success(t('settings.password.changed'));
    } catch (error) {
      if (isApiError(error) && error.code === 'INVALID_CREDENTIALS') {
        setError('current_password', {
          type: 'server',
          message: t('settings.password.wrongCurrent'),
        });
        setFocus('current_password');
        return;
      }
      setFormError(errorMessage(error));
    }
  });

  // O `PasswordInput` do Mantine não liga o erro ao campo (`aria-invalid`, `aria-describedby`).
  const a11y = (name: Field, errs: FieldErrors<ChangePasswordValues>) => {
    const errorId = `${ids}-${name}-error`;
    return {
      'aria-invalid': Boolean(errs[name]) || undefined,
      'aria-describedby': errs[name] ? errorId : undefined,
      errorProps: { id: errorId },
      error: errs[name]?.message,
    };
  };
  const toggle = {
    visible,
    onVisibilityChange: setVisible,
    visibilityToggleFocusable: true,
    visibilityToggleButtonProps: {
      'aria-label': t('settings.password.show'),
      'aria-pressed': visible,
    },
  };

  return (
    <form
      method="post"
      noValidate
      aria-label={t('settings.password.title')}
      onSubmit={(event) => void onSubmit(event)}
    >
      <Stack gap="md">
        {formError && (
          <Alert color="red" role="alert">
            {formError}
          </Alert>
        )}
        <PasswordInput
          label={t('settings.password.current')}
          autoComplete="current-password"
          required
          {...toggle}
          {...a11y('current_password', errors)}
          {...register('current_password')}
        />
        <PasswordInput
          label={t('settings.password.new')}
          description={t('settings.password.newHint')}
          autoComplete="new-password"
          required
          {...toggle}
          {...a11y('new_password', errors)}
          {...register('new_password')}
        />
        <PasswordInput
          label={t('settings.password.confirm')}
          autoComplete="new-password"
          required
          {...toggle}
          {...a11y('confirm', errors)}
          {...register('confirm')}
        />
        <div>
          <Button type="submit" variant="default" loading={update.isPending}>
            {t('settings.password.submit')}
          </Button>
        </div>
      </Stack>
    </form>
  );
}
