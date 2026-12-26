import {
  Alert,
  Button,
  Group,
  Input,
  Modal,
  SegmentedControl,
  Stack,
  TextInput,
} from '@mantine/core';
import { zodResolver } from '@hookform/resolvers/zod';
import { useId, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { applyFieldErrors, errorMessage, type ErrorMessageOverrides } from '@/api/errors';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { t } from '@/i18n/pt-BR';
import { useCreateAgentGrant } from '../api';
import {
  createAgentGrantSchema,
  VALIDITY_DAYS,
  type CreateAgentGrantBody,
  type CreateAgentGrantValues,
} from '../schemas';
import { TokenReveal } from './TokenReveal';

const tokenErrors: ErrorMessageOverrides = {
  issues: { too_many_agent_grants: t('agents.token.limit') },
};

const validityLabel = (days: number) =>
  days === 365 ? t('agents.token.year') : t('agents.token.days', { count: days });

/**
 * Criar token (FE-122): nome e validade, depois o token. Ele existe só no estado deste componente, que
 * a página monta ao abrir e desmonta ao fechar. Fechar sem copiar pede confirmação.
 */
export function CreateTokenDialog({
  serverUrl,
  onClose,
}: {
  serverUrl: string;
  onClose: () => void;
}) {
  const [token, setToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const requestClose = () => {
    if (token !== null && !copied) setLeaving(true);
    else onClose();
  };

  return (
    <>
      <Modal
        opened
        onClose={requestClose}
        title={t(token === null ? 'agents.token.dialogTitle' : 'agents.token.readyTitle')}
        closeOnClickOutside={token === null}
        closeButtonProps={{ 'aria-label': t('actions.close') }}
        centered
      >
        {token === null ? (
          <TokenForm onCreated={setToken} onCancel={onClose} />
        ) : (
          <TokenReveal
            token={token}
            serverUrl={serverUrl}
            onCopied={() => setCopied(true)}
            onClose={requestClose}
          />
        )}
      </Modal>
      <ConfirmDialog
        opened={leaving}
        title={t('agents.token.leaveTitle')}
        message={t('agents.token.leaveMessage')}
        confirmLabel={t('agents.token.leave')}
        cancelLabel={t('agents.token.stay')}
        onCancel={() => setLeaving(false)}
        onConfirm={onClose}
      />
    </>
  );
}

function TokenForm({
  onCreated,
  onCancel,
}: {
  onCreated: (token: string) => void;
  onCancel: () => void;
}) {
  const create = useCreateAgentGrant();
  const [formError, setFormError] = useState<string | null>(null);
  const validityId = useId();
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<CreateAgentGrantValues, unknown, CreateAgentGrantBody>({
    resolver: zodResolver(createAgentGrantSchema),
    defaultValues: { name: '', expires_in_days: 90 },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const { token } = await create.mutateAsync(values);
      onCreated(token);
    } catch (error) {
      const applied = applyFieldErrors<keyof CreateAgentGrantValues>(error, setError, tokenErrors);
      if (applied === 0) setFormError(errorMessage(error, tokenErrors));
    }
  });

  return (
    <form noValidate onSubmit={(event) => void onSubmit(event)}>
      <Stack gap="md">
        {formError && (
          <Alert color="red" role="alert">
            {formError}
          </Alert>
        )}
        <TextInput
          label={t('agents.token.name')}
          description={t('agents.token.nameHint')}
          placeholder={t('agents.token.namePlaceholder')}
          required
          maxLength={60}
          autoComplete="off"
          data-autofocus
          error={errors.name?.message}
          {...register('name')}
        />
        <Input.Wrapper label={t('agents.token.validity')} labelElement="div" id={validityId}>
          <Controller
            control={control}
            name="expires_in_days"
            render={({ field }) => (
              <SegmentedControl
                fullWidth
                mt={4}
                aria-label={t('agents.token.validity')}
                value={String(field.value)}
                onChange={(value) => field.onChange(Number(value))}
                data={VALIDITY_DAYS.map((days) => ({
                  value: String(days),
                  label: validityLabel(days),
                }))}
              />
            )}
          />
        </Input.Wrapper>
        <Group justify="flex-end">
          <Button variant="default" onClick={onCancel} disabled={create.isPending}>
            {t('actions.cancel')}
          </Button>
          <Button type="submit" loading={create.isPending}>
            {t('agents.token.submit')}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
