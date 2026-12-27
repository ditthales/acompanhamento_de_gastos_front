import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Button,
  Center,
  Group,
  Loader,
  Modal,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { applyFieldErrors, errorMessage } from '@/api/errors';
import { toast } from '@/components/Toast';
import { useCycleStatements } from '@/features/transactions/hooks/useStatements';
import { t } from '@/i18n/pt-BR';
import { z } from '@/lib/zod';
import { useAdjustDates, type AdjustDatesBody } from '../hooks/useAdjustDates';
import type { SettleableItem } from '../hooks/useChecklist';

const isoDate = z.iso.date(t('validation.date'));

/** `closing_date` só existe na fatura; vazio quando o cartão não tem dia de fechamento. */
const datesSchema = z
  .object({ closing_date: z.union([isoDate, z.literal('')]), due_date: isoDate })
  .refine((v) => v.closing_date === '' || v.due_date > v.closing_date, {
    message: t('dashboard.checklist.adjustDialog.dueBeforeClosing'),
    path: ['due_date'],
  });
type DatesValues = z.infer<typeof datesSchema>;

/**
 * "Ajustar data" (FE-119): a data de um item do checklist, só neste ciclo, para quando o banco ou o
 * salário mudam de dia por causa de dia útil. Na fatura, também o fechamento, que vem de
 * `GET …/statements` porque o checklist só traz o vencimento.
 */
export function AdjustDatesDialog({
  item,
  cycleId,
  onClose,
}: {
  item: SettleableItem | null;
  cycleId: string;
  onClose: () => void;
}) {
  return (
    <Modal
      opened={item !== null}
      onClose={onClose}
      title={item ? t('dashboard.checklist.adjustDialog.title', { label: item.label }) : ''}
      closeButtonProps={{ 'aria-label': t('actions.close') }}
      centered
    >
      {item?.item_kind === 'statement' ? (
        <StatementDates key={item.item_id} item={item} cycleId={cycleId} onClose={onClose} />
      ) : (
        item && <DatesForm key={item.item_id} item={item} closingDate={null} onClose={onClose} />
      )}
    </Modal>
  );
}

function StatementDates({
  item,
  cycleId,
  onClose,
}: {
  item: SettleableItem;
  cycleId: string;
  onClose: () => void;
}) {
  const statements = useCycleStatements(cycleId);
  const statement = statements.data?.find((s) => s.id === item.item_id);
  if (statement) {
    // Fechada com a data real (FE-162), só o vencimento se ajusta aqui.
    const closingDate = statement.closed_on === null ? (statement.closing_date ?? '') : null;
    return <DatesForm item={item} closingDate={closingDate} onClose={onClose} />;
  }
  if (statements.isError) return <Text role="alert">{errorMessage(statements.error)}</Text>;
  return (
    <Center py="lg">
      <Loader aria-label={t('app.loading')} />
    </Center>
  );
}

function DatesForm({
  item,
  closingDate,
  onClose,
}: {
  item: SettleableItem;
  /** `null`: o item não é fatura, ou ela já fechou, e o campo de fechamento não aparece. */
  closingDate: string | null;
  onClose: () => void;
}) {
  const adjust = useAdjustDates();
  const [formError, setFormError] = useState<string | null>(null);
  // Como estava ao abrir (FE-152): se mudar em outro aparelho, só vai no salvar o que se mexeu aqui.
  const [initial] = useState<DatesValues>({
    closing_date: closingDate ?? '',
    due_date: item.due_date ?? '',
  });
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<DatesValues>({ resolver: zodResolver(datesSchema), defaultValues: initial });

  const save = async (body: AdjustDatesBody, message: string) => {
    setFormError(null);
    try {
      await adjust.mutateAsync({ item, body });
      toast.success(message);
      onClose();
    } catch (error) {
      if (applyFieldErrors<keyof DatesValues>(error, setError) === 0) {
        setFormError(errorMessage(error));
      }
    }
  };

  const onSubmit = handleSubmit((values) => {
    const body: AdjustDatesBody = {
      ...(values.closing_date &&
        values.closing_date !== initial.closing_date && { closing_date: values.closing_date }),
      ...(values.due_date !== initial.due_date && { due_date: values.due_date }),
    };
    if (Object.keys(body).length === 0) {
      onClose();
      return undefined;
    }
    return save(body, t('dashboard.checklist.adjustDialog.saved', { label: item.label }));
  });

  const due = (
    <TextInput
      type="date"
      label={t(
        item.type === 'income'
          ? 'dashboard.checklist.adjustDialog.receive'
          : 'dashboard.checklist.adjustDialog.due',
      )}
      required
      data-autofocus={closingDate === null || undefined}
      error={errors.due_date?.message}
      {...register('due_date')}
    />
  );

  return (
    <form noValidate onSubmit={(event) => void onSubmit(event)}>
      <Stack gap="md">
        <Text size="sm">{t('dashboard.checklist.adjustDialog.body')}</Text>
        {formError && (
          <Alert color="red" role="alert">
            {formError}
          </Alert>
        )}
        {closingDate === null ? (
          due
        ) : (
          <SimpleGrid cols={2} spacing="sm">
            <TextInput
              type="date"
              label={t('dashboard.checklist.adjustDialog.closing')}
              data-autofocus
              error={errors.closing_date?.message}
              {...register('closing_date')}
            />
            {due}
          </SimpleGrid>
        )}
        {item.custom_dates && (
          <Button
            variant="subtle"
            size="compact-sm"
            style={{ alignSelf: 'flex-start' }}
            disabled={adjust.isPending}
            onClick={() =>
              void save(
                { custom_dates: false },
                t('dashboard.checklist.adjustDialog.restored', { label: item.label }),
              )
            }
          >
            {t(
              closingDate === null
                ? 'dashboard.checklist.adjustDialog.restore'
                : 'dashboard.checklist.adjustDialog.restoreCard',
            )}
          </Button>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            {t('actions.cancel')}
          </Button>
          <Button type="submit" loading={adjust.isPending}>
            {t('dashboard.checklist.adjustDialog.confirm')}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
