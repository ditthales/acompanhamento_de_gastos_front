import { Alert, Button, Stack, Text } from '@mantine/core';
import { errorMessage } from '@/api/errors';
import { toast } from '@/components/Toast';
import { useReopenCycle } from '@/features/cycles/api';
import { t } from '@/i18n/pt-BR';

export interface ClosedCycleAlertProps {
  cycle: { id: string; label: string };
  message: string;
  onReopened?: () => void;
  role?: 'alert';
}

/** O ciclo do lançamento está fechado: diz isso e oferece reabrir. */
export function ClosedCycleAlert({ cycle, message, onReopened, role }: ClosedCycleAlertProps) {
  const reopen = useReopenCycle();
  return (
    <Alert color="orange" role={role ?? 'note'} mb={role ? undefined : 'sm'}>
      <Stack gap="xs" align="flex-start">
        <Text size="sm">{message}</Text>
        <Button
          size="compact-sm"
          variant="light"
          color="orange"
          loading={reopen.isPending}
          onClick={() =>
            reopen.mutate(cycle.id, {
              onSuccess: () => {
                toast.success(t('transactions.form.reopened', { label: cycle.label }));
                onReopened?.();
              },
              onError: (error) => toast.error(errorMessage(error)),
            })
          }
        >
          {t('transactions.form.reopen', { label: cycle.label })}
        </Button>
      </Stack>
    </Alert>
  );
}
