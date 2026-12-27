import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, Group, Select, Stack, Text, TextInput } from '@mantine/core';
import { useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { applyFieldErrors, errorMessage } from '@/api/errors';
import { toast } from '@/components/Toast';
import { ResendVerificationButton } from '@/features/auth/components/ResendVerificationButton';
import type { UpdateMeBody } from '@/features/auth/schemas';
import type { MeResponse } from '@/features/auth/types';
import { t } from '@/i18n/pt-BR';
import { useUnsavedForm } from '@/lib/unsaved';
import { useUpdateMe } from '../hooks/useUpdateMe';
import {
  DEFAULT_TIMEZONE,
  profileSchema,
  timezoneOptions,
  type ProfileData,
  type ProfileValues,
} from '../schemas';

/**
 * Nome e fuso do Perfil (FE-013). Salvar manda só os campos alterados (`PATCH /v1/me`); o e-mail
 * aparece só para leitura (BE-016 não troca e-mail no MVP). `onNameChange` mostra ao lado como
 * o nome vai aparecer nos gastos divididos, enquanto o usuário digita.
 */
export function ProfileForm({
  me,
  onNameChange,
}: {
  me: MeResponse;
  onNameChange?: (name: string) => void;
}) {
  const update = useUpdateMe();
  const [formError, setFormError] = useState<string | null>(null);
  const zones = useMemo(() => timezoneOptions(me.timezone), [me.timezone]);

  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, dirtyFields, isDirty },
  } = useForm<ProfileValues, unknown, ProfileData>({
    resolver: zodResolver(profileSchema),
    // Mudou no servidor: entra no campo, menos se a pessoa já mexeu nele (FE-152).
    values: { display_name: me.display_name, timezone: me.timezone || DEFAULT_TIMEZONE },
    resetOptions: { keepDirtyValues: true },
  });

  useUnsavedForm(isDirty);

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const body: UpdateMeBody = {};
    if (dirtyFields.display_name && values.display_name !== me.display_name) {
      body.display_name = values.display_name;
    }
    if (dirtyFields.timezone && values.timezone !== me.timezone) body.timezone = values.timezone;
    if (Object.keys(body).length === 0) {
      reset(values);
      return;
    }
    try {
      const user = await update.mutateAsync(body);
      reset({ display_name: user.display_name, timezone: user.timezone });
      onNameChange?.(user.display_name);
      toast.success(t('settings.profile.saved'));
    } catch (error) {
      if (applyFieldErrors<keyof ProfileValues>(error, setError) === 0) {
        setFormError(errorMessage(error));
      }
    }
  });

  const nameField = register('display_name', {
    onChange: (event: { target: { value: string } }) => onNameChange?.(event.target.value),
  });

  return (
    <form
      noValidate
      aria-label={t('settings.profile.title')}
      onSubmit={(event) => void onSubmit(event)}
    >
      <Stack gap="md">
        {formError && (
          <Alert color="red" role="alert">
            {formError}
          </Alert>
        )}
        <TextInput
          label={t('settings.profile.name')}
          autoComplete="name"
          required
          maxLength={80}
          error={errors.display_name?.message}
          {...nameField}
        />
        <Stack gap={6}>
          <TextInput
            label={t('settings.profile.email')}
            description={t('settings.profile.emailHint')}
            value={me.email}
            readOnly
            variant="filled"
          />
          {/* Altura fixa: confirmar em outra aba não empurra o resto do formulário. */}
          <Group gap="xs" mih={26}>
            <Text size="sm" c="dimmed">
              {t(
                me.email_verified_at ? 'settings.profile.verified' : 'settings.profile.unverified',
              )}
            </Text>
            {!me.email_verified_at && (
              <ResendVerificationButton
                email={me.email}
                label={t('settings.profile.resend')}
                variant="subtle"
                size="compact-sm"
              />
            )}
          </Group>
        </Stack>
        <Controller
          control={control}
          name="timezone"
          render={({ field }) => (
            <Select
              label={t('settings.profile.timezone')}
              placeholder={t('settings.profile.timezoneSearch')}
              nothingFoundMessage={t('settings.profile.timezoneEmpty')}
              data={zones}
              searchable
              allowDeselect={false}
              limit={50}
              value={field.value}
              onChange={(value) => field.onChange(value ?? DEFAULT_TIMEZONE)}
              onBlur={field.onBlur}
              ref={field.ref}
              name={field.name}
              error={errors.timezone?.message}
            />
          )}
        />
        <div>
          <Button type="submit" loading={update.isPending} disabled={!isDirty}>
            {t('settings.profile.save')}
          </Button>
        </div>
      </Stack>
    </form>
  );
}
