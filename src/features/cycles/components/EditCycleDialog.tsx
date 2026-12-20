import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, Group, Modal, SimpleGrid, Stack, Textarea, TextInput } from '@mantine/core';
import { IconLock } from '@tabler/icons-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import {
  applyFieldErrors,
  errorMessage,
  isApiError,
  type ErrorMessageOverrides,
} from '@/api/errors';
import { toast } from '@/components/Toast';
import { t } from '@/i18n/pt-BR';
import { useUpdateCycle } from '../api';
import {
  cycleChanges,
  editCycleDefaults,
  editCycleSchema,
  type EditCycleData,
  type EditCycleValues,
} from '../schemas';
import type { Cycle, UpdatedCycle } from '../types';

/** Datas travadas continuam legíveis: são informação, não só um controle apagado. */
const readable = { input: { opacity: 1 } };

const cycleErrors: ErrorMessageOverrides = {
  codes: {
    CYCLE_OVERLAP: t('cycles.edit.errors.CYCLE_OVERLAP'),
    CYCLE_CLOSED: t('cycles.edit.errors.CYCLE_CLOSED'),
  },
};

export interface EditCycleDialogProps {
  /** Ciclo a editar; `null` fecha o diálogo. */
  cycle: Cycle | null;
  onClose: () => void;
  /** Depois de salvar, com a resposta (traz `transactions_outside_range`). */
  onSaved: (updated: UpdatedCycle) => void;
}

/** "Editar ciclo" (FE-030): nome, datas e notas. Em ciclo fechado as datas ficam travadas. */
export function EditCycleDialog({ cycle, onClose, onSaved }: EditCycleDialogProps) {
  return (
    <Modal
      opened={cycle !== null}
      onClose={onClose}
      title={cycle ? t('cycles.edit.title', { label: cycle.label }) : ''}
      size="md"
      closeButtonProps={{ 'aria-label': t('actions.close') }}
    >
      {cycle && <EditCycleForm key={cycle.id} cycle={cycle} onClose={onClose} onSaved={onSaved} />}
    </Modal>
  );
}

function EditCycleForm({
  cycle,
  onClose,
  onSaved,
}: {
  cycle: Cycle;
  onClose: () => void;
  onSaved: (updated: UpdatedCycle) => void;
}) {
  const update = useUpdateCycle();
  const [formError, setFormError] = useState<string | null>(null);
  const closed = cycle.status === 'closed';

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<EditCycleValues, unknown, EditCycleData>({
    resolver: zodResolver(editCycleSchema),
    defaultValues: editCycleDefaults(cycle),
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const body = cycleChanges(cycle, values);
    if (Object.keys(body).length === 0) {
      onClose();
      return;
    }
    try {
      const updated = await update.mutateAsync({ id: cycle.id, body });
      toast.success(t('cycles.edit.saved', { label: updated.label }));
      onSaved(updated);
      onClose();
    } catch (error) {
      if (isApiError(error) && error.code === 'CYCLE_OVERLAP') {
        const message = t('cycles.edit.errors.CYCLE_OVERLAP');
        setError('start_date', { type: 'server', message });
        setError('end_date', { type: 'server', message });
        return;
      }
      const applied = applyFieldErrors<keyof EditCycleValues>(error, setError, cycleErrors);
      if (applied === 0) setFormError(errorMessage(error, cycleErrors));
    }
  });

  return (
    <form
      noValidate
      aria-label={t('cycles.edit.title', { label: cycle.label })}
      onSubmit={(event) => void onSubmit(event)}
    >
      <Stack gap="md">
        {formError && (
          <Alert color="red" role="alert">
            {formError}
          </Alert>
        )}
        <TextInput
          label={t('cycles.edit.label')}
          description={t('cycles.edit.labelHint')}
          required
          maxLength={40}
          autoComplete="off"
          data-autofocus
          error={errors.label?.message}
          {...register('label')}
        />
        <Stack gap={6}>
          <SimpleGrid cols={2} spacing="sm">
            <TextInput
              type="date"
              label={t('cycles.edit.start')}
              required
              disabled={closed}
              styles={readable}
              leftSection={closed ? <IconLock size={16} aria-hidden="true" /> : undefined}
              error={errors.start_date?.message}
              {...register('start_date')}
            />
            <TextInput
              type="date"
              label={t('cycles.edit.end')}
              required
              disabled={closed}
              styles={readable}
              leftSection={closed ? <IconLock size={16} aria-hidden="true" /> : undefined}
              error={errors.end_date?.message}
              {...register('end_date')}
            />
          </SimpleGrid>
          {closed && (
            <Alert variant="light" color="gray" p="xs" fz="sm">
              {t('cycles.edit.datesLocked')}
            </Alert>
          )}
        </Stack>
        <Textarea
          label={t('cycles.edit.notes')}
          maxLength={1000}
          autosize
          minRows={2}
          maxRows={6}
          error={errors.notes?.message}
          {...register('notes')}
        />
        <Group justify="flex-end" mt="sm">
          <Button variant="default" onClick={onClose}>
            {t('actions.cancel')}
          </Button>
          <Button type="submit" loading={update.isPending}>
            {t('cycles.edit.save')}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
