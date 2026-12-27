import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Anchor, Button, Group, Modal, Radio, Stack, Text, TextInput } from '@mantine/core';
import { useId, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { Link } from 'react-router';
import { applyFieldErrors, errorMessage, isApiError } from '@/api/errors';
import { PersonPicker } from '@/components/PersonPicker';
import { toast } from '@/components/Toast';
import { usePeople } from '@/features/people/api';
import { t } from '@/i18n/pt-BR';
import { useInvite } from '../api';
import { INVITE_ACCESS, inviteSchema, type InviteBody } from '../schemas';
import classes from './Members.module.css';

interface InviteDialogProps {
  workspaceName: string;
  /** Pessoas do cadastro que já têm conta ligada: não dá para ligar de novo. */
  linkedPeople: readonly string[];
  onClose: () => void;
}

/**
 * Convite (FE-141): para quem, o que a pessoa vai ver e, antes do botão, uma frase com o resultado das
 * escolhas. "Só o que deve" precisa saber de quem é a conta.
 */
export function InviteDialog(props: InviteDialogProps) {
  return (
    <Modal
      opened
      onClose={props.onClose}
      title={t('members.invite.title', { name: props.workspaceName })}
      size="lg"
      centered
      closeButtonProps={{ 'aria-label': t('actions.close') }}
    >
      <InviteForm {...props} />
    </Modal>
  );
}

function InviteForm({ workspaceName, linkedPeople, onClose }: InviteDialogProps) {
  const invite = useInvite();
  const people = usePeople();
  const ids = useId();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<InviteBody>({
    resolver: zodResolver(inviteSchema),
    defaultValues: { email: '', access: 'editor', person_id: null },
  });
  const [email, access, personId] = useWatch({ control, name: ['email', 'access', 'person_id'] });

  const available = people.data?.filter(
    (p) => !p.is_self && p.archived_at === null && !linkedPeople.includes(p.id),
  );
  const person = available?.find((p) => p.id === personId)?.name;
  const who = email.trim() || t('members.invite.someone');
  // Sem a pessoa, a frase de "Só o que deve" não teria de quem falar: o campo já diz o que falta.
  const summary =
    access === 'person'
      ? person && t('members.invite.summary.person', { who, person })
      : t(`members.invite.summary.${access}`, { who, workspace: workspaceName });

  const onSubmit = handleSubmit(async (body) => {
    setFormError(null);
    try {
      await invite.mutateAsync(body);
      toast.success(t('members.invite.sent', { email: body.email }));
      onClose();
    } catch (error) {
      if (isApiError(error) && error.code === 'ALREADY_MEMBER') {
        setError('email', { type: 'server', message: errorMessage(error) }, { shouldFocus: true });
        return;
      }
      if (applyFieldErrors<keyof InviteBody>(error, setError) === 0) {
        setFormError(errorMessage(error));
      }
    }
  });

  return (
    <form
      noValidate
      aria-label={t('members.invite.action')}
      onSubmit={(event) => void onSubmit(event)}
    >
      <Stack gap="lg">
        {formError && (
          <Alert color="red" role="alert">
            {formError}
          </Alert>
        )}
        <TextInput
          label={t('members.invite.email')}
          description={t('members.invite.emailHint')}
          type="email"
          autoComplete="off"
          required
          data-autofocus
          error={errors.email?.message}
          {...register('email')}
        />
        <Controller
          control={control}
          name="access"
          render={({ field }) => (
            <Radio.Group
              label={t('members.invite.access')}
              value={field.value}
              onChange={field.onChange}
            >
              <Stack gap="xs" mt={6}>
                {INVITE_ACCESS.map((option) => (
                  <Radio.Card
                    key={option}
                    value={option}
                    className={classes.option}
                    aria-labelledby={`${ids}-${option}`}
                    aria-describedby={`${ids}-${option}-hint`}
                  >
                    <Radio.Indicator mt={2} />
                    <div>
                      <div id={`${ids}-${option}`} className={classes.optionName}>
                        {t(`members.access.${option}`)}
                      </div>
                      <Text size="sm" c="dimmed" id={`${ids}-${option}-hint`}>
                        {t(`members.invite.options.${option}`)}
                      </Text>
                    </div>
                  </Radio.Card>
                ))}
              </Stack>
            </Radio.Group>
          )}
        />
        {available?.length === 0 ? (
          access === 'person' && (
            <Alert color="yellow" role="status">
              {t('members.invite.noPeople')}{' '}
              <Anchor component={Link} to="/pessoas" inherit>
                {t('members.invite.addPerson')}
              </Anchor>
            </Alert>
          )
        ) : (
          <Controller
            control={control}
            name="person_id"
            render={({ field, fieldState }) => (
              <PersonPicker
                label={t(
                  access === 'person' ? 'members.invite.person' : 'members.invite.personOptional',
                )}
                description={t(
                  access === 'person'
                    ? 'members.invite.personHint'
                    : 'members.invite.personOptionalHint',
                )}
                placeholder={t('members.invite.personPlaceholder')}
                excludeSelf
                excludeIds={linkedPeople}
                clearable={access !== 'person'}
                required={access === 'person'}
                value={field.value ?? null}
                onChange={(id) => field.onChange(id)}
                error={fieldState.error?.message}
              />
            )}
          />
        )}
        {summary && (
          <p className={classes.summary} aria-live="polite">
            {summary}
          </p>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={invite.isPending}>
            {t('actions.cancel')}
          </Button>
          <Button type="submit" loading={invite.isPending}>
            {t('members.invite.submit')}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
