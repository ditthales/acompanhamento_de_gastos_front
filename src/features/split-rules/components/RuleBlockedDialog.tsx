import { Anchor, Button, Group, List, Modal, Stack, Text, Title } from '@mantine/core';
import { Link } from 'react-router';
import { useSession } from '@/features/auth/session';
import { useBlockerNames } from '@/features/accounts/hooks/useAccounts';
import { t } from '@/i18n/pt-BR';

export interface RuleBlockers {
  ruleName: string;
  /** `installment_plan_ids` do `422 rule_in_use` (BE-044). */
  planIds: string[];
  /** `recurring_template_ids` do `422 rule_in_use` (BE-044). */
  recurringIds: string[];
}

/**
 * Por que a regra não pode ser arquivada (FE-023): os parcelamentos e recorrentes ativos que a
 * usam, com links. Os nomes vêm das listas (BE-080 e BE-090), buscadas só agora; sem elas, cada
 * item aparece pelo id.
 */
export function RuleBlockedDialog({
  blockers,
  onClose,
}: {
  blockers: RuleBlockers | null;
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
      title={blockers ? t('splitRules.blocked.title', { name: blockers.ruleName }) : ''}
      centered
    >
      {blockers && (
        <Stack gap="md">
          <Text size="sm">{t('splitRules.blocked.body')}</Text>
          {loading && (
            <Text size="sm" c="dimmed" role="status">
              {t('splitRules.blocked.loading')}
            </Text>
          )}
          {blockers.planIds.length > 0 && (
            <Stack gap={4}>
              <Title order={3} size="h6">
                {t('splitRules.blocked.plans')}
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
                        t('splitRules.blocked.unknownPlan', { id: id.slice(0, 8) })}
                    </Anchor>
                  </List.Item>
                ))}
              </List>
            </Stack>
          )}
          {blockers.recurringIds.length > 0 && (
            <Stack gap={4}>
              <Title order={3} size="h6">
                {t('splitRules.blocked.recurring')}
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
                        t('splitRules.blocked.unknownRecurring', { id: id.slice(0, 8) })}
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
