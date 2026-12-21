import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, Group, Stack, Textarea, TextInput } from '@mantine/core';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { applyFieldErrors, errorMessage, type ErrorMessageOverrides } from '@/api/errors';
import { toast } from '@/components/Toast';
import { t } from '@/i18n/pt-BR';
import { useCreatePerson, useUpdatePerson } from '../hooks/usePeople';
import {
  personChanges,
  personFormDefaults,
  personFormSchema,
  toPersonFields,
  type PersonFormData,
  type PersonFormValues,
} from '../schemas';
import type { Person } from '../types';

/** Mensagens por campo dos erros desta tela (BE-024 a BE-026). */
export const personErrors: ErrorMessageOverrides = {
  codes: { DUPLICATE_NAME: t('people.errors.DUPLICATE_NAME') },
  issues: {
    self_person: t('people.errors.self_person'),
    used_in_split_rule: t('people.errors.used_in_split_rule'),
  },
};

export interface PersonFormProps {
  /** Pessoa a editar; sem ela, cadastra uma nova. */
  person?: Person | null;
  /** Nome sugerido de uma pessoa nova (FE-014). */
  initialName?: string;
  /** Só o nome, sem as notas (FE-014). */
  compact?: boolean;
  onDone: () => void;
}

/** Formulário de pessoa (FE-022): nome e notas. Editar manda `PATCH` só com o que mudou. */
export function PersonForm({ person, initialName, compact = false, onDone }: PersonFormProps) {
  const create = useCreatePerson();
  const update = useUpdatePerson();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<PersonFormValues, unknown, PersonFormData>({
    resolver: zodResolver(personFormSchema),
    defaultValues: {
      ...personFormDefaults(person),
      ...(initialName ? { name: initialName } : {}),
    },
  });

  /** No primeiro acesso a lista logo acima já mostra o que foi salvo: sem aviso. */
  const notify = (message: string) => {
    if (!compact) toast.success(message);
  };

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      if (person) {
        const body = personChanges(person, values);
        if (Object.keys(body).length > 0) await update.mutateAsync({ id: person.id, body });
        notify(t('people.saved', { name: values.name }));
      } else {
        await create.mutateAsync(toPersonFields(values));
        notify(t('people.created', { name: values.name }));
      }
      onDone();
    } catch (error) {
      const applied = applyFieldErrors<keyof PersonFormValues>(error, setError, personErrors);
      if (applied === 0) setFormError(errorMessage(error, personErrors));
    }
  });

  const title = person ? t('people.editTitle', { name: person.name }) : t('people.newTitle');

  return (
    <form noValidate aria-label={title} onSubmit={(event) => void onSubmit(event)}>
      <Stack gap="md">
        {formError && (
          <Alert color="red" role="alert">
            {formError}
          </Alert>
        )}
        <TextInput
          label={t('people.fields.name')}
          required
          maxLength={60}
          data-autofocus
          autoComplete="off"
          error={errors.name?.message}
          {...register('name')}
        />
        {!compact && (
          <Textarea
            label={t('people.fields.notes')}
            description={t('people.fields.notesHint')}
            maxLength={500}
            autosize
            minRows={3}
            maxRows={8}
            error={errors.notes?.message}
            {...register('notes')}
          />
        )}
        <Group justify="flex-end" mt="sm">
          <Button variant="default" onClick={onDone}>
            {t('actions.cancel')}
          </Button>
          <Button type="submit" loading={create.isPending || update.isPending}>
            {t('registry.save')}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
