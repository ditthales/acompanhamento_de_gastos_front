import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, Group, Modal, Stack, TextInput } from '@mantine/core';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { applyFieldErrors, errorMessage } from '@/api/errors';
import { toast } from '@/components/Toast';
import type { MeWorkspace } from '@/features/auth/types';
import { t } from '@/i18n/pt-BR';
import { useCreateWorkspace } from '../api';
import { createWorkspaceSchema, type CreateWorkspaceBody } from '../schemas';

/** "Criar espaço" (FE-140): só o nome. Quem abre o espaço novo é quem chamou. */
export function CreateWorkspaceDialog({
  opened,
  onClose,
  onCreated,
}: {
  opened: boolean;
  onClose: () => void;
  onCreated: (workspace: MeWorkspace) => void;
}) {
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={t('workspaces.form.title')}
      centered
      closeButtonProps={{ 'aria-label': t('actions.close') }}
    >
      <CreateForm onClose={onClose} onCreated={onCreated} />
    </Modal>
  );
}

function CreateForm({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (workspace: MeWorkspace) => void;
}) {
  const create = useCreateWorkspace();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<CreateWorkspaceBody>({
    resolver: zodResolver(createWorkspaceSchema),
    defaultValues: { name: '' },
  });

  const onSubmit = handleSubmit(async (body) => {
    setFormError(null);
    try {
      const workspace = await create.mutateAsync(body);
      toast.success(t('workspaces.form.created', { name: workspace.name }));
      onClose();
      onCreated(workspace);
    } catch (error) {
      if (applyFieldErrors<keyof CreateWorkspaceBody>(error, setError) === 0) {
        setFormError(errorMessage(error));
      }
    }
  });

  return (
    <form
      noValidate
      aria-label={t('workspaces.form.title')}
      onSubmit={(event) => {
        // O diálogo pode estar dentro de outra tela com formulário.
        event.stopPropagation();
        void onSubmit(event);
      }}
    >
      <Stack gap="md">
        {formError && (
          <Alert color="red" role="alert">
            {formError}
          </Alert>
        )}
        <TextInput
          label={t('workspaces.form.name')}
          description={t('workspaces.form.hint')}
          placeholder={t('workspaces.form.placeholder')}
          required
          maxLength={80}
          data-autofocus
          error={errors.name?.message}
          {...register('name')}
        />
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={create.isPending}>
            {t('actions.cancel')}
          </Button>
          <Button type="submit" loading={create.isPending}>
            {t('workspaces.form.submit')}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
