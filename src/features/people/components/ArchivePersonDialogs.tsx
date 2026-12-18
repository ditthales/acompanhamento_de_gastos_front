import { Anchor, Button, Group, List, Modal, Stack, Text } from '@mantine/core';
import { Link } from 'react-router';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { t } from '@/i18n/pt-BR';
import { absMoney, balanceDirection } from '../balance';
import { useSplitRuleNames, type ArchivePersonPreview } from '../hooks/usePeople';
import type { Person } from '../types';

export interface ArchiveConfirmProps {
  /** Pessoa e o resultado do `dry_run` (BE-026), sem regras ativas. */
  target: { person: Person; preview: ArchivePersonPreview } | null;
  loading: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Confirmação de arquivar (FE-022). Com saldo em aberto, a pergunta traz o valor e o sentido
 * ("Parceira ainda deve R$ 682,10" ou "Você ainda deve R$ 50,00 a Mãe"); sem saldo, só explica
 * que o histórico continua.
 */
export function ArchivePersonConfirm({
  target,
  loading,
  onConfirm,
  onCancel,
}: ArchiveConfirmProps) {
  const name = target?.person.name ?? '';
  const cents = target?.preview.open_balance_cents ?? 0;
  const direction = balanceDirection(cents);
  const vars = { name, amount: absMoney(cents) };

  const message =
    direction === 'settled' ? (
      t('people.archive.body', { name })
    ) : (
      <Stack gap="xs">
        <Text size="sm" fw={600}>
          {direction === 'owes_me'
            ? t('people.archive.owesMe', vars)
            : t('people.archive.iOwe', vars)}
        </Text>
        <Text size="sm" c="dimmed">
          {t('people.archive.balanceNote', { name })}
        </Text>
      </Stack>
    );

  return (
    <ConfirmDialog
      opened={target !== null}
      title={t('registry.archiveTitle', { name })}
      message={message}
      confirmLabel={t('registry.archive')}
      loading={loading}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}

/**
 * Bloqueio de arquivar (FE-022): a pessoa participa de regras de divisão ativas. Lista as regras
 * com link para a tela de divisão (FE-023); os nomes vêm de `GET {ws}/split-rules` (BE-040),
 * buscado só agora. Sem eles, cada regra aparece pelo id.
 */
export function ArchivePersonBlocked({
  blocked,
  onClose,
}: {
  blocked: { person: Person; ruleIds: string[] } | null;
  onClose: () => void;
}) {
  const names = useSplitRuleNames(blocked !== null);
  const name = blocked?.person.name ?? '';
  return (
    <Modal
      opened={blocked !== null}
      onClose={onClose}
      title={t('people.blocked.title', { name })}
      centered
    >
      {blocked && (
        <Stack gap="md">
          <Text size="sm">{t('people.blocked.body', { name })}</Text>
          {names.isFetching && !names.data && (
            <Text size="sm" c="dimmed" role="status">
              {t('people.blocked.loading')}
            </Text>
          )}
          <List size="sm" spacing={4}>
            {blocked.ruleIds.map((id) => (
              <List.Item key={id}>
                <Anchor
                  component={Link}
                  to={`/cadastros/divisao?editar=${encodeURIComponent(id)}`}
                  onClick={onClose}
                >
                  {names.data?.get(id) ?? t('people.blocked.unknownRule', { id: id.slice(0, 8) })}
                </Anchor>
              </List.Item>
            ))}
          </List>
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
