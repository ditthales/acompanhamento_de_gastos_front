import { Button, Group, Skeleton, Stack, Switch, Text, Title } from '@mantine/core';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { errorMessage } from '@/api/errors';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useCan } from '@/features/auth/guards';
import { useToday } from '@/features/auth/hooks/useToday';
import {
  BudgetChecklistItem,
  isBudgetItem,
} from '@/features/budgets/components/BudgetChecklistItem';
import type { ChecklistItem as Item } from '@/features/cycles/types';
import { GoalChecklistItem } from '@/features/goals/components/GoalChecklistItem';
import { isGoalItem } from '@/features/goals/hooks/useGoalMovement';
import { DeletePlanDialog } from '@/features/installments/components/DeletePlanDialog';
import { NotificationInvite } from '@/features/notifications/components/NotificationInvite';
import { settlementDialogParams } from '@/features/settlements/components/SettlementDialog';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import {
  useChecklist,
  type InstallmentItem,
  type RecurringItem,
  type SettleableItem,
  type StatementItem,
} from '../hooks/useChecklist';
import { useDueItems } from '../hooks/useDueItems';
import { useSettleToggle } from '../hooks/useSettleToggle';
import classes from './Checklist.module.css';
import { AdjustAmountDialog } from './AdjustAmountDialog';
import { AdjustDatesDialog } from './AdjustDatesDialog';
import { BankBalance } from './BankBalance';
import { ChecklistItem } from './ChecklistItem';
import { CloseStatementDialog, ReopenStatementDialog } from './CloseStatementDialog';
import { SettleAmountDialog } from './SettleAmountDialog';

/** `?pendentes=1` liga o filtro "Só pendentes" (fica na URL, para voltar com ele). */
const PENDING_PARAM = 'pendentes';

/** `?vencidas=1` deixa só o que venceu ou vence hoje: o que o número no ícone conta (FE-159). */
const DUE_PARAM = 'vencidas';

const pendingTotal = (items: Item[]) => items.reduce((sum, i) => sum + i.pending_cents, 0);

/**
 * Checklist de despesas e receitas (FE-041), a coluna `pg` da planilha. A caixa chama o endpoint
 * do `item_kind` (`useSettleToggle`), muda na hora e volta se a API falhar; o aviso de sucesso tem
 * "Desfazer" por 5 s. Fatura paga em parte: a caixa completa o pagamento (FE-085). No saldo com uma pessoa, a caixa abre "Registrar acerto" (FE-071); no que eu
 * devo a ela, já no sentido "Paguei a" e com o valor (FE-080).
 * "Ajustar data" muda o vencimento só neste ciclo (`AdjustDatesDialog`, FE-119), e
 * "Mudar valor neste ciclo", o valor de um recorrente (`AdjustAmountDialog`, FE-132).
 * "Fechar fatura" grava a data e o valor reais (`CloseStatementDialog`, FE-162).
 * "Excluir parcelamento" apaga a prestação inteira (`DeletePlanDialog`, FE-138).
 * O saldo no banco abre a coluna de receitas (`BankBalance`, FE-161).
 * As reservas e os orçamentos têm a própria linha (`GoalChecklistItem`, FE-094, e
 * `BudgetChecklistItem`, FE-126).
 * `?vencidas=1` mostra só o que o servidor conta como de hoje ou atrasado (`DueNotice`, FE-159).
 * Ciclo fechado ou `viewer`: caixas desabilitadas.
 */
export function Checklist({
  cycleId,
  readOnly,
  isCurrent,
}: {
  cycleId: string;
  readOnly: boolean;
  /** O ciclo atual, o único em que o saldo no banco muda. */
  isCurrent: boolean;
}) {
  const [params, setParams] = useSearchParams();
  const due = useDueItems();
  // Sem a lista do servidor, melhor mostrar tudo do que um filtro errado.
  const dueOnly = params.get(DUE_PARAM) === '1' && !due.isLoadingError;
  const pendingOnly = !dueOnly && params.get(PENDING_PARAM) === '1';
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    if (dueOnly) section.current?.scrollIntoView();
  }, [dueOnly]);
  const checklist = useChecklist(cycleId, { pendingOnly });
  const toggle = useSettleToggle(cycleId);
  const canSettle = useCan('editor') && !readOnly;
  const today = useToday();
  const [payingOther, setPayingOther] = useState<StatementItem | null>(null);
  const [adjusting, setAdjusting] = useState<SettleableItem | null>(null);
  const [adjustingAmount, setAdjustingAmount] = useState<RecurringItem | null>(null);
  const [deletingPlan, setDeletingPlan] = useState<InstallmentItem | null>(null);
  const [closing, setClosing] = useState<StatementItem | null>(null);
  const [reopening, setReopening] = useState<StatementItem | null>(null);
  const [unpaying, setUnpaying] = useState<StatementItem | null>(null);

  const setFilter = (param: string, value: boolean) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set(param, '1');
        else next.delete(param);
        return next;
      },
      { replace: true },
    );

  // Desmarcar uma fatura apaga o valor registrado, então pergunta antes (FE-085).
  const onToggle = (item: SettleableItem, settled: boolean) => {
    if (!settled && item.item_kind === 'statement') setUnpaying(item);
    else toggle(item, settled);
  };

  const hasUpcoming = [
    ...(checklist.data?.expenses ?? []),
    ...(checklist.data?.incomes ?? []),
  ].some((item) => item.due_date !== null && item.pending_cents !== 0);

  let content;
  if (checklist.isLoadingError) {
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
  } else if (!checklist.data || (dueOnly && !due.data)) {
    content = (
      <div className={classes.columns} role="status" aria-label={t('app.loading')}>
        <Skeleton height={160} />
        <Skeleton height={160} />
      </div>
    );
  } else {
    const isDue = (item: Item) =>
      !dueOnly ||
      due.data!.items.some(
        (d) =>
          d.cycle_id === cycleId &&
          d.due_date <= due.data!.today &&
          d.item_kind === item.item_kind &&
          d.item_id === item.item_id,
      );
    const expenses = checklist.data.expenses.filter(isDue);
    const incomes = checklist.data.incomes.filter(isDue);
    const columns = [
      {
        key: 'expenses',
        title: t('dashboard.checklist.expenses'),
        items: expenses,
        remaining: t('dashboard.checklist.pendingExpenses', {
          value: formatMoney(pendingTotal(expenses)),
        }),
        empty: t('dashboard.checklist.emptyExpenses'),
      },
      {
        key: 'incomes',
        title: t('dashboard.checklist.incomes'),
        items: incomes,
        remaining: t('dashboard.checklist.pendingIncomes', {
          value: formatMoney(pendingTotal(incomes)),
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
            {column.key === 'incomes' && !dueOnly && (
              <BankBalance cycleId={cycleId} canEdit={canSettle && isCurrent} />
            )}
            {column.items.length === 0 ? (
              <Text size="sm" c="dimmed" py="sm">
                {dueOnly
                  ? t('dashboard.checklist.nothingDue')
                  : pendingOnly
                    ? t('dashboard.checklist.allDone')
                    : column.empty}
              </Text>
            ) : (
              <ul className={classes.list} aria-labelledby={`checklist-${column.key}`}>
                {column.items.map((item) =>
                  isGoalItem(item) ? (
                    <GoalChecklistItem
                      key={`${item.item_kind}-${item.item_id}`}
                      item={item}
                      cycleId={cycleId}
                      canSettle={canSettle}
                    />
                  ) : isBudgetItem(item) ? (
                    <BudgetChecklistItem
                      key={`${item.item_kind}-${item.item_id}`}
                      item={item}
                      cycleId={cycleId}
                      canClose={canSettle}
                    />
                  ) : (
                    <ChecklistItem
                      key={`${item.item_kind}-${item.item_id}`}
                      item={item}
                      cycleId={cycleId}
                      today={today}
                      canSettle={canSettle}
                      onToggle={onToggle}
                      onPayOther={setPayingOther}
                      onCloseStatement={setClosing}
                      onReopenStatement={setReopening}
                      onAdjustDates={setAdjusting}
                      onAdjustAmount={setAdjustingAmount}
                      onDeletePlan={setDeletingPlan}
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
                  ),
                )}
              </ul>
            )}
          </div>
        ))}
      </div>
    );
  }

  return (
    <section aria-labelledby="checklist-title" ref={section} className={classes.section}>
      <Group justify="space-between" align="center" mb="sm">
        <Title order={2} size="h4" id="checklist-title">
          {t('dashboard.checklist.title')}
        </Title>
        {dueOnly ? (
          <Button variant="default" size="xs" onClick={() => setFilter(DUE_PARAM, false)}>
            {t('dashboard.checklist.showAll')}
          </Button>
        ) : (
          <Switch
            label={t('dashboard.checklist.pendingOnly')}
            checked={pendingOnly}
            onChange={(event) => setFilter(PENDING_PARAM, event.currentTarget.checked)}
          />
        )}
      </Group>
      {dueOnly && (
        <Text size="sm" c="dimmed" mb="sm">
          {t('dashboard.checklist.dueOnly')}
        </Text>
      )}
      {isCurrent && !dueOnly && hasUpcoming && <NotificationInvite />}
      {content}
      <SettleAmountDialog
        item={payingOther}
        onClose={() => setPayingOther(null)}
        // Total zerado: nada foi pago, e o registro sai.
        onConfirm={(item, cents) =>
          cents === 0 ? toggle(item, false) : toggle(item, true, { amountCents: cents })
        }
      />
      <CloseStatementDialog
        statement={closing && { id: closing.item_id, label: closing.label }}
        cycleId={cycleId}
        onClose={() => setClosing(null)}
      />
      <ReopenStatementDialog
        statement={reopening && { id: reopening.item_id, label: reopening.label }}
        paid={reopening !== null && reopening.status !== 'open'}
        onClose={() => setReopening(null)}
      />
      <AdjustDatesDialog item={adjusting} cycleId={cycleId} onClose={() => setAdjusting(null)} />
      <AdjustAmountDialog item={adjustingAmount} onClose={() => setAdjustingAmount(null)} />
      {deletingPlan && (
        <DeletePlanDialog
          planId={deletingPlan.installment_plan_id}
          name={deletingPlan.label}
          onClose={() => setDeletingPlan(null)}
        />
      )}
      <ConfirmDialog
        opened={unpaying !== null}
        title={t('dashboard.checklist.unpay.title', { label: unpaying?.label ?? '' })}
        message={t('dashboard.checklist.unpay.body', {
          value: formatMoney(unpaying?.settled_amount_cents ?? unpaying?.amount_cents ?? 0),
        })}
        confirmLabel={t('dashboard.checklist.unpay.confirm')}
        onConfirm={() => {
          if (unpaying) toggle(unpaying, false);
          setUnpaying(null);
        }}
        onCancel={() => setUnpaying(null)}
      />
    </section>
  );
}
