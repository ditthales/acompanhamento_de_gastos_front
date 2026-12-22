import { Button, Group, Skeleton, Stack, Switch, Text, Title } from '@mantine/core';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { errorMessage } from '@/api/errors';
import { toast } from '@/components/Toast';
import { useCan } from '@/features/auth/guards';
import { useSession } from '@/features/auth/session';
import type { ChecklistItem as Item } from '@/features/cycles/types';
import { settlementDialogParams } from '@/features/settlements/components/SettlementDialog';
import { t } from '@/i18n/pt-BR';
import { todayIn } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { useChecklist, useSettleItem, type SettleableItem } from '../hooks/useChecklist';
import classes from './Checklist.module.css';
import { ChecklistItem } from './ChecklistItem';
import { SettleAmountDialog } from './SettleAmountDialog';

/** `?pendentes=1` liga o filtro "Só pendentes" (fica na URL, para voltar com ele). */
const PENDING_PARAM = 'pendentes';

const pendingTotal = (items: Item[]) => items.reduce((sum, i) => sum + i.pending_cents, 0);

/**
 * Checklist de despesas e receitas (FE-041), a coluna `pg` da planilha. A caixa chama o endpoint
 * do `item_kind` (`useSettleItem`), muda na hora e volta se a API falhar; o aviso de sucesso tem
 * "Desfazer" por 5 s. No saldo com uma pessoa, a caixa abre "Registrar acerto" (FE-071); no que eu
 * devo a ela, já no sentido "Paguei a" e com o valor (FE-080).
 * Ciclo fechado ou `viewer`: caixas desabilitadas.
 */
export function Checklist({ cycleId, readOnly }: { cycleId: string; readOnly: boolean }) {
  const [params, setParams] = useSearchParams();
  const pendingOnly = params.get(PENDING_PARAM) === '1';
  const checklist = useChecklist(cycleId, { pendingOnly });
  const settle = useSettleItem(cycleId);
  const canSettle = useCan('editor') && !readOnly;
  const { user } = useSession();
  const today = todayIn(user?.timezone);
  const [payingOther, setPayingOther] = useState<SettleableItem | null>(null);

  const setPendingOnly = (value: boolean) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set(PENDING_PARAM, '1');
        else next.delete(PENDING_PARAM);
        return next;
      },
      { replace: true },
    );

  /** Marca ou desmarca, com "Desfazer" que volta ao estado anterior exato. */
  const toggle = (item: SettleableItem, settled: boolean, amountCents?: number | null) => {
    const previousAmount = item.item_kind === 'statement' ? item.settled_amount_cents : null;
    settle.mutate(
      { item, settled, amountCents },
      {
        onSuccess: () => {
          const message = settled
            ? t(
                item.type === 'income'
                  ? 'dashboard.checklist.received'
                  : 'dashboard.checklist.paid',
                {
                  label: item.label,
                },
              )
            : t('dashboard.checklist.unpaid', { label: item.label });
          toast.success(message, {
            onUndo: () =>
              settle.mutate(
                { item, settled: !settled, amountCents: settled ? undefined : previousAmount },
                { onError: (error) => toast.error(errorMessage(error)) },
              ),
          });
        },
        onError: (error) => toast.error(errorMessage(error)),
      },
    );
  };

  let content;
  if (checklist.isError) {
    content = (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('dashboard.checklist.loadError')} {errorMessage(checklist.error)}
        </Text>
        <Button variant="default" onClick={() => void checklist.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  } else if (!checklist.data) {
    content = (
      <div className={classes.columns} role="status" aria-label={t('app.loading')}>
        <Skeleton height={160} />
        <Skeleton height={160} />
      </div>
    );
  } else {
    const columns = [
      {
        key: 'expenses',
        title: t('dashboard.checklist.expenses'),
        items: checklist.data.expenses,
        remaining: t('dashboard.checklist.pendingExpenses', {
          value: formatMoney(pendingTotal(checklist.data.expenses)),
        }),
        empty: t('dashboard.checklist.emptyExpenses'),
      },
      {
        key: 'incomes',
        title: t('dashboard.checklist.incomes'),
        items: checklist.data.incomes,
        remaining: t('dashboard.checklist.pendingIncomes', {
          value: formatMoney(pendingTotal(checklist.data.incomes)),
        }),
        empty: t('dashboard.checklist.emptyIncomes'),
      },
    ];
    content = (
      <div className={classes.columns}>
        {columns.map((column) => (
          <div key={column.key} className={classes.column}>
            <div className={classes.columnHead}>
              <Title order={3} size="h5" id={`checklist-${column.key}`}>
                {column.title}
              </Title>
              <span className={classes.remaining}>{column.remaining}</span>
            </div>
            {column.items.length === 0 ? (
              <Text size="sm" c="dimmed" py="sm">
                {pendingOnly ? t('dashboard.checklist.allDone') : column.empty}
              </Text>
            ) : (
              <ul className={classes.list} aria-labelledby={`checklist-${column.key}`}>
                {column.items.map((item) => (
                  <ChecklistItem
                    key={`${item.item_kind}-${item.item_id}`}
                    item={item}
                    cycleId={cycleId}
                    today={today}
                    canSettle={canSettle}
                    onToggle={(i, settled) => toggle(i, settled)}
                    onPayOther={setPayingOther}
                    onSettlePerson={(i) =>
                      setParams((current) =>
                        settlementDialogParams(current, {
                          personId: i.item_id,
                          cycleId,
                          ...(i.item_kind === 'payable' && {
                            direction: 'paid',
                            amountCents: i.pending_cents,
                          }),
                          // Com combinado, o acerto esperado é o que falta dele (FE-083).
                          ...(i.item_kind === 'receivable' &&
                            i.agreed_cents !== null && { amountCents: i.pending_cents }),
                        }),
                      )
                    }
                  />
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    );
  }

  return (
    <section aria-labelledby="checklist-title">
      <Group justify="space-between" align="center" mb="sm">
        <Title order={2} size="h4" id="checklist-title">
          {t('dashboard.checklist.title')}
        </Title>
        <Switch
          label={t('dashboard.checklist.pendingOnly')}
          checked={pendingOnly}
          onChange={(event) => setPendingOnly(event.currentTarget.checked)}
        />
      </Group>
      {content}
      <SettleAmountDialog
        item={payingOther}
        onClose={() => setPayingOther(null)}
        onConfirm={(item, cents) => toggle(item, true, cents)}
      />
    </section>
  );
}
