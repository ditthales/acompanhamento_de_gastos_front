import { Alert, Button, Text } from '@mantine/core';
import { IconChevronRight } from '@tabler/icons-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ApiError, errorMessage } from '@/api/errors';
import { MoneyText } from '@/components/MoneyText';
import { toast } from '@/components/Toast';
import { useAccountList } from '@/features/accounts/hooks/useAccounts';
import { useRecentCycles } from '@/features/cycles/api';
import { t } from '@/i18n/pt-BR';
import { formatDate } from '@/lib/dates';
import { useOutbox } from '../hooks/useOutbox';
import { discard, put, type OutboxItem } from '../lib/outbox';
import { useSendNow } from './OutboxSync';
import classes from './WaitingTransactions.module.css';

/** `?dialog=aguardando&id=…` abre um lançamento da fila para corrigir. */
export const QUEUED_TRANSACTION_DIALOG = 'aguardando';

/** Tira da fila, com "Desfazer". Se ele já foi enviado, diz onde excluir. */
export async function discardWithUndo(item: OutboxItem): Promise<void> {
  const removed = await discard(item.id);
  if (!removed) {
    toast.error(t('outbox.alreadySent'));
    return;
  }
  toast.success(t('outbox.discarded', { description: item.body.description }), {
    onUndo: () => void put(removed),
  });
}

function useSending() {
  const sendNow = useSendNow();
  const [sending, setSending] = useState(false);
  const send = async () => {
    setSending(true);
    try {
      if (!(await sendNow()) && !navigator.onLine) toast.error(t('outbox.stillOffline'));
    } finally {
      setSending(false);
    }
  };
  return { sending, send };
}

/**
 * Os lançamentos que esperam na fila (FE-157), no topo de Lançamentos. São de todos os ciclos do espaço:
 * o que ainda não foi enviado nunca pode ficar escondido por um filtro. A borda tracejada é a mesma do
 * que está pendente.
 */
export function WaitingTransactions({ cycleId }: { cycleId: string }) {
  const items = useOutbox();
  const accounts = useAccountList().data ?? [];
  const cycles = useRecentCycles().data ?? [];
  const [params] = useSearchParams();
  const { sending, send } = useSending();
  if (items.length === 0) return null;

  const hrefOf = (id: string) => {
    const next = new URLSearchParams(params);
    next.set('dialog', QUEUED_TRANSACTION_DIALOG);
    next.set('id', id);
    return `?${next.toString()}`;
  };
  return (
    <section className={classes.waiting} aria-labelledby="waiting-title">
      <div className={classes.head}>
        <div>
          <h2 id="waiting-title" className={classes.title}>
            {t('outbox.waiting')}
          </h2>
          <Text size="sm" c="dimmed">
            {t('outbox.outOfTotals')}
          </Text>
        </div>
        <Button size="xs" variant="light" loading={sending} onClick={() => void send()}>
          {t('outbox.sendNow')}
        </Button>
      </div>
      <ul className={classes.rows} aria-labelledby="waiting-title">
        {items.map((item) => {
          const { body } = item;
          const place = [
            accounts.find((a) => a.id === body.account_id)?.name,
            body.cycle_id !== cycleId && cycles.find((c) => c.id === body.cycle_id)?.label,
          ].filter(Boolean);
          return (
            <li key={item.id} className={classes.row}>
              <Link to={hrefOf(item.id)} className={classes.link}>
                <span className={classes.date}>{formatDate(body.occurred_on).slice(0, 5)}</span>
                <span className={classes.text}>
                  <span className={classes.description}>{body.description}</span>
                  {place.length > 0 && <span className={classes.place}>{place.join(', ')}</span>}
                  {item.error && (
                    <span className={classes.reason}>
                      <strong>{t('outbox.review')}.</strong>{' '}
                      {errorMessage(new ApiError(item.error))}
                    </span>
                  )}
                </span>
                <MoneyText
                  cents={body.amount_cents}
                  tone="auto"
                  income={body.type === 'income'}
                  fw={500}
                />
                <IconChevronRight size={16} aria-hidden="true" className={classes.chevron} />
              </Link>
              <Button
                variant="subtle"
                color="gray"
                size="compact-sm"
                className={classes.discard}
                aria-label={t('outbox.discardLabel', { description: body.description })}
                onClick={() => void discardWithUndo(item)}
              >
                {t('outbox.discard')}
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** No painel: os números ainda não contam com estes. */
export function WaitingNotice({ to }: { to: string }) {
  const items = useOutbox();
  if (items.length === 0) return null;
  const refused = items.filter((i) => i.status === 'review').length;
  return (
    <Alert color={refused > 0 ? 'orange' : 'gray'} className={classes.notice}>
      <Text size="sm" fw={600}>
        {items.length === 1 ? t('outbox.countOne') : t('outbox.count', { count: items.length })}
      </Text>
      <Text size="sm">
        {refused > 0
          ? t(refused === 1 ? 'outbox.needsReviewOne' : 'outbox.needsReview', { count: refused })
          : t('outbox.outOfTotals')}{' '}
        <Link to={to} className={classes.noticeLink}>
          {t('outbox.see')}
        </Link>
      </Text>
    </Alert>
  );
}
