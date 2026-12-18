import { Anchor, Button, Group, List, Modal, Stack, Text, Title } from '@mantine/core';
import { Link } from 'react-router';
import { useSession } from '@/features/auth/session';
import { t } from '@/i18n/pt-BR';
import { useBlockerNames } from '../hooks/useAccounts';

export interface ArchiveBlockers {
  accountName: string;
  /** `installment_plan_ids` de `account_has_active_installments` (BE-034). */
  planIds: string[];
  /** `recurring_template_ids` de `account_has_active_recurring` (BE-034). */
  recurringIds: string[];
}

/**
 * O que impede arquivar a conta (FE-020): os parcelamentos e recorrentes dos `details` da
 * recusa, com links. Os nomes vêm das listas de parcelamentos (BE-080) e recorrentes (BE-090),
 * buscadas só agora; sem elas, cada item aparece pelo id.
 */
export function ArchiveBlockedDialog({
  blockers,
  onClose,
}: {
  blockers: ArchiveBlockers | null;
  onClose: () => void;
}) {
  const ws = useSession().workspaceId ?? '';
  const { planNames: plans, recurringNames: recurring } = useBlockerNames(ws, {
    plans: (blockers?.planIds.length ?? 0) > 0,
    recurring: (blockers?.recurringIds.length ?? 0) > 0,
  });
  const loading = plans.isFetching || recurring.isFetching;

  return (
    <Modal
      opened={blockers !== null}
      onClose={onClose}
      title={blockers ? t('accounts.blocked.title', { name: blockers.accountName }) : ''}
      centered
    >
      {blockers && (
        <Stack gap="md">
          <Text size="sm">{t('accounts.blocked.body')}</Text>
          {loading && (
            <Text size="sm" c="dimmed" role="status">
              {t('accounts.blocked.loading')}
            </Text>
          )}
          {blockers.planIds.length > 0 && (
            <Stack gap={4}>
              <Title order={3} size="h6">
                {t('accounts.blocked.plans')}
              </Title>
              <List size="sm" spacing={4}>
                {blockers.planIds.map((id) => (
                  <List.Item key={id}>
                    <Anchor
                      component={Link}
                      to={`/prestacoes/${encodeURIComponent(id)}`}
                      onClick={onClose}
                    >
                      {plans.data?.get(id) ??
                        t('accounts.blocked.unknownPlan', { id: id.slice(0, 8) })}
                    </Anchor>
                  </List.Item>
                ))}
              </List>
            </Stack>
          )}
          {blockers.recurringIds.length > 0 && (
            <Stack gap={4}>
              <Title order={3} size="h6">
                {t('accounts.blocked.recurring')}
              </Title>
              <List size="sm" spacing={4}>
                {blockers.recurringIds.map((id) => (
                  <List.Item key={id}>
                    <Anchor
                      component={Link}
                      to={`/cadastros/recorrentes?editar=${encodeURIComponent(id)}`}
                      onClick={onClose}
                    >
                      {recurring.data?.get(id) ??
                        t('accounts.blocked.unknownRecurring', { id: id.slice(0, 8) })}
                    </Anchor>
                  </List.Item>
                ))}
              </List>
            </Stack>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose} data-autofocus>
              {t('actions.close')}
            </Button>
          </Group>
        </Stack>
      )}
    </Modal>
  );
}
