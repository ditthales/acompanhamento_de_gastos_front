import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, Stack, TextInput } from '@mantine/core';
import { IconLock } from '@tabler/icons-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { applyFieldErrors, errorMessage, isApiError } from '@/api/errors';
import { toast } from '@/components/Toast';
import type { WorkspaceDetail } from '@/features/workspace/api';
import { updateWorkspaceSchema, type UpdateWorkspaceBody } from '@/features/workspace/schemas';
import { t } from '@/i18n/pt-BR';
import { useUnsavedForm } from '@/lib/unsaved';
import { useUpdateWorkspace } from '../hooks/useUpdateWorkspace';

/**
 * Seção Espaço (FE-025): nome do workspace e moeda. Só o `owner` edita o nome (`PATCH {ws}`,
 * BE-022); `editor` e `viewer` veem o campo desabilitado, sem botão. A moeda é sempre só leitura
 * (BRL no MVP) e nunca vai no corpo. Um `403` (o papel mudou desde que a tela abriu) vira texto.
 */
/** Campo desabilitado ainda legível: o Mantine apaga o texto (opacidade 0,6) e a moeda some. */
const readable = { input: { opacity: 1 } };

export function WorkspaceForm({ workspace }: { workspace: WorkspaceDetail }) {
  const update = useUpdateWorkspace();
  const [formError, setFormError] = useState<string | null>(null);
  const isOwner = workspace.role === 'owner';
  const canEdit = isOwner && workspace.archived_at === null;

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty },
  } = useForm<UpdateWorkspaceBody>({
    resolver: zodResolver(updateWorkspaceSchema),
    // Mudou no servidor: entra no campo, menos se a pessoa já mexeu nele (FE-152).
    values: { name: workspace.name },
    resetOptions: { keepDirtyValues: true },
  });

  useUnsavedForm(isDirty);

  const onSubmit = handleSubmit(async ({ name }) => {
    setFormError(null);
    if (name === workspace.name) {
      reset({ name });
      return;
    }
    try {
      const saved = await update.mutateAsync({ name });
      reset({ name: saved.name });
      toast.success(t('settings.workspace.saved'));
    } catch (error) {
      if (isApiError(error) && error.code === 'FORBIDDEN') {
        setFormError(t('settings.workspace.forbidden'));
        return;
      }
      if (applyFieldErrors<keyof UpdateWorkspaceBody>(error, setError) === 0) {
        setFormError(errorMessage(error));
      }
    }
  });

  return (
    <form
      noValidate
      aria-label={t('settings.workspace.title')}
      onSubmit={(event) => void onSubmit(event)}
    >
      <Stack gap="md">
        {formError && (
          <Alert color="red" role="alert">
            {formError}
          </Alert>
        )}
        {canEdit ? (
          <TextInput
            label={t('settings.workspace.name')}
            required
            maxLength={80}
            error={errors.name?.message}
            {...register('name')}
          />
        ) : (
          // Fora do React Hook Form: campo desabilitado não recebe o valor do `register`.
          <TextInput
            label={t('settings.workspace.name')}
            description={t(
              isOwner ? 'settings.workspace.archivedName' : 'settings.workspace.ownerOnly',
            )}
            value={workspace.name}
            disabled
            readOnly
            styles={readable}
            rightSection={<IconLock size={16} stroke={1.6} aria-hidden="true" />}
          />
        )}
        <TextInput
          label={t('settings.workspace.currency')}
          description={t('settings.workspace.currencyHint')}
          value={t('settings.workspace.currencyValue')}
          disabled
          readOnly
          styles={readable}
        />
        {canEdit && (
          <div>
            <Button type="submit" loading={update.isPending} disabled={!isDirty}>
              {t('settings.workspace.save')}
            </Button>
          </div>
        )}
      </Stack>
    </form>
  );
}
