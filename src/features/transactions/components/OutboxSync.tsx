import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { toast } from '@/components/Toast';
import { useAccounts } from '@/features/accounts/api';
import { useSession } from '@/features/auth/session';
import { useCategories } from '@/features/categories/api';
import { useRecentCycles } from '@/features/cycles/api';
import { usePeople } from '@/features/people/api';
import { usePeopleList } from '@/features/people/hooks/usePeople';
import { useSplitRuleList } from '@/features/split-rules/hooks/useSplitRules';
import { t } from '@/i18n/pt-BR';
import { invalidateTransaction } from '../hooks/useCreateTransaction';
import { getItems, watchOutbox } from '../lib/outbox';
import { createOutboxSync, type OutboxSync as Sync } from '../lib/outbox-sync';

let current: Sync | null = null;

/** Envia o que espera (FE-157) enquanto há sessão e servidor. Não mostra nada além do resultado. */
export function OutboxSync() {
  const { user, serverDown, unconfirmed } = useSession();
  const qc = useQueryClient();
  const userId = user?.id;
  // Aberta pelos dados do aparelho, a sessão pode ser de outra pessoa: espera o servidor dizer.
  const connected = !serverDown && !unconfirmed;

  useEffect(() => watchOutbox(), []);
  useEffect(() => {
    if (!userId || !connected) return;
    const sync = createOutboxSync({
      userId,
      onResult: ({ sent, refused }) => {
        for (const { workspace_id, body } of sent) {
          void invalidateTransaction(qc, workspace_id, body.cycle_id ?? '');
        }
        if (sent.length === 1) {
          toast.success(t('outbox.sentOne', { description: sent[0]!.body.description }));
        } else if (sent.length > 1) toast.success(t('outbox.sent', { count: sent.length }));
        if (refused.length > 0) {
          toast.error(
            refused.length === 1
              ? t('outbox.refusedOne', { description: refused[0]!.body.description })
              : t('outbox.refused', { count: refused.length }),
            { title: t('outbox.review') },
          );
        }
      },
    });
    current = sync;
    return () => {
      sync.stop();
      if (current === sync) current = null;
    };
  }, [userId, connected, qc]);
  return null;
}

/** "Enviar agora". `true` se nada da pessoa ficou esperando. */
export function useSendNow(): () => Promise<boolean> {
  const session = useSession();
  return async () => {
    if (!current) {
      await session.retry();
      // A sessão renovada liga o envio na próxima renderização.
      await new Promise((resolve) => setTimeout(resolve));
    }
    await current?.run();
    return !getItems().some((i) => i.user_id === session.user?.id);
  };
}

/**
 * Busca com antecedência o que o formulário usa, para dar para lançar sem conexão mesmo que a pessoa
 * nunca o tenha aberto com ela.
 */
export function KeepFormData() {
  useAccounts();
  useCategories();
  useSplitRuleList();
  useRecentCycles();
  usePeople();
  usePeopleList();
  return null;
}
