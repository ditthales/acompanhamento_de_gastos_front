import { Anchor, Badge, Button, Group, Modal, Skeleton, Stack, Text, Title } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import {
  IconArrowLeft,
  IconPencil,
  IconReceiptOff,
  IconSearch,
  IconTrash,
} from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { errorMessage, isApiError } from '@/api/errors';
import { CategoryChip } from '@/components/CategoryChip';
import { EmptyState } from '@/components/EmptyState';
import { useCan } from '@/features/auth/guards';
import { useCategories } from '@/features/categories/api';
import { useRecentCycles } from '@/features/cycles/api';
import { useSplitRuleList } from '@/features/split-rules/hooks/useSplitRules';
import { manualSharesText } from '@/features/split-rules/lib/split-editor';
import { transactionDialogParams } from '@/features/transactions/components/TransactionDialog';
import { useWorkspace } from '@/features/workspace/api';
import { t } from '@/i18n/pt-BR';
import { formatDate, formatMonth } from '@/lib/dates';
import { installmentLabel } from '@/lib/installments';
import { formatMoney } from '@/lib/money';
import { CancelPlanDialog } from '../components/CancelPlanDialog';
import { DeletePlanDialog } from '../components/DeletePlanDialog';
import { InstallmentPlanForm } from '../components/InstallmentPlanForm';
import { InstallmentTimeline } from '../components/InstallmentTimeline';
import { amountsText } from '../lib/plan-math';
import { useInstallmentPlan } from '../hooks/useInstallmentPlan';
import type { InstallmentPlanDetail } from '../types';
import classes from './InstallmentPlanPage.module.css';

function BackLink({ income = false }: { income?: boolean }) {
  return (
    <Anchor
      component={Link}
      to={income ? '/prestacoes?tipo=receber' : '/prestacoes'}
      size="sm"
      className={classes.back}
    >
      <IconArrowLeft size={16} aria-hidden="true" />
      {t('installments.detail.back')}
    </Anchor>
  );
}

/** Parcela atual, restantes, saldo e término: os números de `status` (BE-082), só formatados. */
function Facts({ plan }: { plan: InstallmentPlanDetail }) {
  const { status } = plan;
  const current =
    status.state === 'active' && status.current_number !== null
      ? installmentLabel(status.current_number, plan.installments_count)
      : t(`installments.state.${status.state === 'active' ? 'finished' : status.state}`);
  const facts = [
    { label: t('installments.detail.current'), value: current },
    { label: t('installments.detail.remaining'), value: String(status.remaining) },
    {
      label: t(
        plan.type === 'income'
          ? 'installments.income.outstanding'
          : 'installments.detail.outstanding',
      ),
      value: formatMoney(status.outstanding_cents),
      sub:
        status.responsibility === 'shared'
          ? t('installments.totals.mine', { amount: formatMoney(status.my_outstanding_cents) })
          : undefined,
    },
    { label: t('installments.detail.endsOn'), value: formatMonth(plan.last_reference_month) },
  ];
  return (
    <section
      className={classes.facts}
      aria-label={t('installments.detail.factsLabel', {
        month: formatMonth(status.reference_month),
      })}
    >
      {facts.map((fact) => (
        <div key={fact.label} className={classes.fact}>
          <span className={classes.factLabel}>{fact.label}</span>
          <span className={classes.factValue}>{fact.value}</span>
          {fact.sub && <span className={classes.factSub}>{fact.sub}</span>}
        </div>
      ))}
    </section>
  );
}

/**
 * `/prestacoes/:planId` (FE-062): o plano, as parcelas da 1ª à última e o que se faz com ele: Editar
 * (o formulário de FE-061 com `PATCH` só do que mudou), Quitar ou cancelar e Excluir (FE-138). Plano
 * cancelado só se exclui.
 */
export function InstallmentPlanPage() {
  const { planId } = useParams();
  const query = useInstallmentPlan(planId);
  const categories = useCategories().data;
  const rules = useSplitRuleList().data;
  const cycles = useRecentCycles().data;
  const workspace = useWorkspace().data;
  const canEdit = useCan('editor');
  const [, setParams] = useSearchParams();
  const [editing, setEditing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const navigate = useNavigate();
  const small = useMediaQuery('(max-width: 40em)');

  const timelineCycles = useMemo(() => {
    const byId = new Map((cycles ?? []).map((c) => [c.id, c.status]));
    const byMonth = new Map((cycles ?? []).map((c) => [c.reference_month, c]));
    return {
      cycleStatus: (id: string) => byId.get(id),
      cycleOfMonth: (month: string) => byMonth.get(month),
      firstCycleMonth: [...byMonth.keys()].sort()[0],
    };
  }, [cycles]);

  if (query.isError) {
    const notFound = isApiError(query.error) && query.error.status === 404;
    return (
      <Stack gap="lg">
        <BackLink />
        {notFound ? (
          <EmptyState
            icon={<IconSearch size={30} stroke={1.5} />}
            title={t('installments.detail.notFound')}
            description={t('installments.detail.notFoundBody')}
            headingOrder={2}
          />
        ) : (
          <Stack gap="sm" align="flex-start">
            <Text role="alert">
              {t('installments.detail.loadError')} {errorMessage(query.error)}
            </Text>
            <Button variant="default" onClick={() => void query.refetch()}>
              {t('actions.retry')}
            </Button>
          </Stack>
        )}
      </Stack>
    );
  }

  const plan = query.data;
  if (!plan) {
    return (
      <Stack gap="lg" role="status" aria-label={t('app.loading')}>
        <Skeleton height={16} width={120} />
        <Skeleton height={36} width="50%" />
        <Skeleton height={88} />
        <Skeleton height={180} />
      </Stack>
    );
  }

  const income = plan.type === 'income';
  const cancelled = plan.status.state === 'cancelled';
  const category = plan.category_id
    ? (categories ?? []).find((c) => c.id === plan.category_id)
    : undefined;
  const rule = plan.split_rule_id ? (rules ?? []).find((r) => r.id === plan.split_rule_id) : null;

  const registerPayment = (target: InstallmentPlanDetail) =>
    setParams((current) =>
      transactionDialogParams(current, {
        description: t('installments.cancel.payoffDescription', { name: target.description }),
        account_id: target.account_id,
        category_id: target.category_id,
        counterparty_person_id: target.counterparty_person_id,
        ...(target.type === 'income' && { type: 'income' as const }),
      }),
    );

  return (
    <Stack gap="xl">
      <Stack gap="sm">
        <BackLink income={income} />
        <Group justify="space-between" align="flex-start" gap="md">
          <Stack gap={6} style={{ flex: '1 1 320px' }}>
            <Group gap="sm" align="center">
              <Title order={1} size="h2">
                {plan.description}
              </Title>
              {cancelled && (
                <Badge color="gray" variant="light" radius="sm" tt="none">
                  {t('installments.detail.cancelledBadge')}
                </Badge>
              )}
            </Group>
            <dl className={classes.meta}>
              {plan.counterparty_person_id && (
                <div>
                  <dt>
                    {t(income ? 'installments.income.person' : 'installments.form.beneficiary')}
                  </dt>
                  <dd>
                    <Anchor
                      component={Link}
                      to={`/pessoas/${encodeURIComponent(plan.counterparty_person_id)}`}
                      inherit
                    >
                      {plan.counterparty_person_name}
                    </Anchor>
                  </dd>
                </div>
              )}
              {plan.account_name && (
                <div>
                  <dt>{t('installments.detail.account')}</dt>
                  <dd>{plan.account_name}</dd>
                </div>
              )}
              {plan.due_day !== null && (
                <div>
                  <dt>{t('installments.income.detail.day')}</dt>
                  <dd className={classes.num}>
                    {t('installments.income.detail.dayValue', { day: plan.due_day })}
                  </dd>
                </div>
              )}
              <div>
                <dt>{t('installments.detail.category')}</dt>
                <dd>
                  {category ? (
                    <CategoryChip category={category} />
                  ) : (
                    t('installments.detail.noCategory')
                  )}
                </dd>
              </div>
              {!income && (
                <div>
                  <dt>{t('installments.detail.split')}</dt>
                  <dd className={classes.num}>
                    {plan.shares.length > 0
                      ? t('installments.detail.perInstallment', {
                          shares: manualSharesText(plan.shares),
                        })
                      : (rule?.name ?? t('installments.detail.mine'))}
                  </dd>
                </div>
              )}
              <div>
                <dt>{t('installments.detail.installment')}</dt>
                <dd className={classes.num}>{amountsText(plan, plan.installments_count)}</dd>
              </div>
            </dl>
            {(plan.purchase_date || plan.total_amount_cents !== null) && (
              <Text size="sm" c="dimmed" className={classes.num}>
                {[
                  plan.purchase_date &&
                    t(
                      income
                        ? 'installments.income.detail.purchase'
                        : 'installments.detail.purchase',
                      { date: formatDate(plan.purchase_date) },
                    ),
                  plan.total_amount_cents !== null &&
                    t(income ? 'installments.income.detail.total' : 'installments.detail.total', {
                      amount: formatMoney(plan.total_amount_cents),
                    }),
                ]
                  .filter(Boolean)
                  .join('. ')}
              </Text>
            )}
          </Stack>
          {canEdit && (
            <Group gap="xs">
              {!cancelled && (
                <>
                  <Button
                    variant="default"
                    leftSection={<IconPencil size={18} aria-hidden="true" />}
                    onClick={() => setEditing(true)}
                  >
                    {t('installments.detail.edit')}
                  </Button>
                  <Button
                    variant="default"
                    color="red"
                    leftSection={<IconReceiptOff size={18} aria-hidden="true" />}
                    onClick={() => setCancelling(true)}
                  >
                    {t('installments.detail.cancel')}
                  </Button>
                </>
              )}
              <Button
                variant="default"
                c="var(--mantine-color-red-light-color)"
                leftSection={<IconTrash size={18} aria-hidden="true" />}
                onClick={() => setDeleting(true)}
              >
                {t('installments.delete.confirm')}
              </Button>
            </Group>
          )}
        </Group>
        {cancelled && plan.cancelled_at && (
          <Text size="sm" c="dimmed">
            {t('installments.detail.cancelledOn', {
              date: formatDate(plan.cancelled_at.slice(0, 10)),
            })}
          </Text>
        )}
      </Stack>

      <Facts plan={plan} />

      <InstallmentTimeline
        name={plan.description}
        installments={plan.installments}
        amounts={plan}
        referenceMonth={plan.status.reference_month}
        cancelled={cancelled}
        income={income}
        {...timelineCycles}
      />

      <Modal
        opened={editing}
        onClose={() => setEditing(false)}
        title={t('installments.edit.title')}
        size="lg"
        fullScreen={small}
        closeButtonProps={{ 'aria-label': t('actions.close') }}
      >
        {editing && (
          <InstallmentPlanForm
            plan={plan}
            currentMonth={plan.status.reference_month}
            hasOpenCycle={Boolean(workspace?.open_cycle_id)}
            onDone={() => setEditing(false)}
          />
        )}
      </Modal>

      {!cancelled && (
        <CancelPlanDialog
          key={String(cancelling)}
          plan={plan}
          opened={cancelling}
          onClose={() => setCancelling(false)}
          onRegisterPayment={registerPayment}
        />
      )}

      {deleting && (
        <DeletePlanDialog
          planId={plan.id}
          name={plan.description}
          onClose={() => setDeleting(false)}
          // `replace`: voltar cairia numa prestação que não existe mais.
          onDeleted={() =>
            void navigate(income ? '/prestacoes?tipo=receber' : '/prestacoes', { replace: true })
          }
        />
      )}
    </Stack>
  );
}
