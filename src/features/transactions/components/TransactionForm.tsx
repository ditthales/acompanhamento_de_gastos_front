import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Anchor,
  Button,
  Checkbox,
  Collapse,
  Group,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Text,
  Textarea,
  TextInput,
  UnstyledButton,
} from '@mantine/core';
import { useHotkeys } from '@mantine/hooks';
import { IconChevronDown, IconLock, IconRepeat, IconTrash } from '@tabler/icons-react';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { ApiError, applyFieldErrors, errorMessage, isApiError } from '@/api/errors';
import { AccountPicker, NOT_FOR_INCOME } from '@/components/AccountPicker';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { CategoryPicker } from '@/components/CategoryPicker';
import { MoneyInput } from '@/components/MoneyInput';
import { PersonPicker } from '@/components/PersonPicker';
import { toast } from '@/components/Toast';
import { useBudgetWatch } from '@/features/budgets/hooks/useCycleBudgets';
import { withOverruns } from '@/features/budgets/lib/overruns';
import { useAccounts } from '@/features/accounts/api';
import { useSession } from '@/features/auth/session';
import type { SessionState } from '@/features/auth/types';
import { useCategories } from '@/features/categories/api';
import { useRecentCycles } from '@/features/cycles/api';
import { usePeople } from '@/features/people/api';
import { usePeopleList } from '@/features/people/hooks/usePeople';
import type { RecurringDraft } from '@/features/recurring/components/RecurringDialog';
import { SplitEditor } from '@/features/split-rules/components/SplitEditor';
import { useSplitParts } from '@/features/split-rules/hooks/useSplitParts';
import { useSplitRuleList } from '@/features/split-rules/hooks/useSplitRules';
import {
  applySuggestion,
  MINE,
  rememberRule,
  splitError,
  splitStateFrom,
  thirdParties,
  toSplitBody,
  type SplitState,
} from '@/features/split-rules/lib/split-editor';
import { t } from '@/i18n/pt-BR';
import { todayIn } from '@/lib/dates';
import { installmentLabel } from '@/lib/installments';
import { formatMoney } from '@/lib/money';
import { readPreference, writePreference } from '@/lib/storage';
import { useCreateTransaction, type Saved } from '../hooks/useCreateTransaction';
import { useCycleSuggestion } from '../hooks/useCycleSuggestion';
import { useCycleStatements } from '../hooks/useStatements';
import {
  useDeleteTransaction,
  useRestoreTransaction,
  useUpdateTransaction,
} from '../hooks/useTransaction';
import {
  formValuesFrom,
  formValuesFromBody,
  payerOf,
  toCreateTransactionBody,
  toUpdateTransactionBody,
  transactionFormSchema,
  type TransactionFormValues,
} from '../schemas';
import { discard, type OutboxItem } from '../lib/outbox';
import { settledWithPerson } from '../lib/settled';
import type { TransactionDetail } from '../types';
import { CycleSuggestionField } from './CycleSuggestionField';
import { DebtSentence } from './DebtSentence';
import { discardWithUndo } from './WaitingTransactions';
import { ClosedCycleAlert } from './ClosedCycleAlert';
import classes from './TransactionForm.module.css';

export interface TransactionFormProps {
  /** Ciclo selecionado no cabeçalho: o ponto de partida até a sugestão do servidor chegar. */
  defaultCycleId: string | null;
  onClose: () => void;
  /** "Criar ciclo" (FE-031) com o mês da sugestão. */
  onCreateCycle: (referenceMonth: string) => void;
  /** Edição (FE-053): o lançamento que o formulário corrige. */
  transaction?: TransactionDetail;
  /** O ciclo do lançamento, se estiver fechado: tudo só para consulta, com a opção de reabrir. */
  readOnlyCycle?: { id: string; label: string };
  /** Um lançamento feito sem conexão, que ainda espera o envio (FE-157). */
  queued?: OutboxItem;
  /** Valores iniciais de um lançamento novo (ex.: a quitação de um parcelamento, FE-062). */
  prefill?: TransactionPrefill;
  /**
   * "É parcelado?" (FE-061): troca para o parcelamento levando descrição, conta, categoria, valor
   * e para quem (FE-136). Na receita (FE-135), leva quem paga no lugar da conta. Sem ela, o link não aparece.
   */
  onInstallments?: (prefill: {
    type: 'expense' | 'income';
    counterparty_person_id: string | null;
    description: string;
    account_id: string | null;
    category_id: string | null;
    amount_cents: number | null;
  }) => void;
  /**
   * "É recorrente?" (FE-129): troca para um item recorrente novo com o que já foi digitado,
   * inclusive a divisão. Sem ela, o link não aparece.
   */
  onRecurring?: (draft: RecurringDraft) => void;
}

export interface TransactionPrefill {
  type?: 'expense' | 'income';
  counterparty_person_id?: string | null;
  description?: string;
  account_id?: string | null;
  category_id?: string | null;
  /** De um texto compartilhado por outro app (FE-155). */
  amount_cents?: number | null;
  notes?: string;
}

/** A última conta usada, por usuário e espaço (`gastos:last-account:<id>:<ws>`; o logout apaga). */
const lastAccountKey = ({ user, workspaceId }: SessionState) =>
  `last-account:${user?.id ?? ''}:${workspaceId ?? ''}`;

/**
 * Lançamento rápido (FE-051), na ordem do Tab: tipo, data, conta, descrição, categoria (`CF` +
 * Enter), valor (Enter salva), para quem ou quem paga, ciclo, divisão e "Mais opções". O ciclo vem da sugestão do
 * servidor até o usuário escolher outro. "Salvar e lançar outro" (Ctrl/Cmd + Enter) mantém data,
 * conta, categoria, ciclo e divisão (FE-170) e limpa o resto. Com outra pessoa em "Quem pagou" (FE-081), a conta e o
 * "Já pago" somem e a frase diz quanto fico devendo.
 */
export function TransactionForm({
  defaultCycleId,
  onClose,
  onCreateCycle,
  transaction: tx,
  readOnlyCycle,
  queued,
  prefill,
  onInstallments,
  onRecurring,
}: TransactionFormProps) {
  const session = useSession();
  const { user } = session;
  const accounts = useAccounts().data ?? [];
  const categories = useCategories().data ?? [];
  const rules = useSplitRuleList().data ?? [];
  const cycles = useRecentCycles().data ?? [];
  const create = useCreateTransaction();
  const update = useUpdateTransaction();
  const watchBudgets = useBudgetWatch();
  const remove = useDeleteTransaction();
  const restore = useRestoreTransaction();
  const editing = tx !== undefined;
  // Parcela: só Data e Notas; o resto é do parcelamento.
  const locked = tx?.installment_plan_id != null;
  const readOnly = readOnlyCycle !== undefined;
  const people = usePeopleList().data ?? [];
  const [initial] = useState(() => (tx ? formValuesFrom(tx) : null));
  const [initialSplit] = useState(() => {
    if (tx) return splitStateFrom(tx);
    if (!queued) return MINE;
    return splitStateFrom({
      split_rule_id: queued.body.split_rule_id ?? null,
      shares: (queued.body.shares ?? []).map((s) => ({
        ...s,
        person_name: people.find((p) => p.id === s.person_id)?.name ?? '',
      })),
    });
  });

  const lastAccount = readPreference<string>(lastAccountKey(session));
  const form = useForm<TransactionFormValues>({
    resolver: zodResolver(transactionFormSchema),
    defaultValues: initial ??
      (queued ? formValuesFromBody(queued.body) : null) ?? {
        type: prefill?.type ?? 'expense',
        occurred_on: todayIn(user?.timezone),
        // A última conta pode ser um cartão, que não aceita receita.
        account_id: prefill?.account_id ?? (prefill?.type === 'income' ? null : lastAccount),
        description: prefill?.description ?? '',
        category_id: prefill?.category_id ?? null,
        amount_cents: prefill?.amount_cents ?? null,
        refund: false,
        cycle_id: defaultCycleId ?? '',
        due_date: '',
        settled: false,
        counterparty_person_id: prefill?.counterparty_person_id ?? null,
        paid_by_person_id: null,
        notes: prefill?.notes ?? '',
      },
  });
  const { control, register, setValue, setError, setFocus, reset, formState } = form;
  const errors = formState.errors;
  const [type, date, chosenAccountId, amount, refund, settled, cycleId, paidBy] = useWatch({
    control,
    name: [
      'type',
      'occurred_on',
      'account_id',
      'amount_cents',
      'refund',
      'settled',
      'cycle_id',
      'paid_by_person_id',
    ],
  });

  const [split, setSplit] = useState<SplitState>(initialSplit);
  const [splitOpen, setSplitOpen] = useState(initialSplit.mode !== 'mine');
  const [moreOpen, setMoreOpen] = useState(
    Boolean(prefill?.notes) ||
      [tx, queued?.body].some((from) => from?.due_date || from?.notes || from?.paid_by_person_id),
  );
  // Na edição o ciclo é o do lançamento: a sugestão não o troca sozinha.
  const [cycleManual, setCycleManual] = useState(editing || queued !== undefined);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [closedCycle, setClosedCycle] = useState<{ id: string; label: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  // Um id por rascunho: reenviar depois de uma falha de rede não duplica o lançamento.
  const draftId = useRef(queued?.id ?? crypto.randomUUID());

  // Quem pagou (FE-081). Outra pessoa: o dinheiro não saiu de uma conta minha, e a escolhida fica
  // guardada no formulário para quando voltar a "eu".
  const self = usePeople().data?.find((p) => p.is_self);
  const payerId = payerOf({ type, paid_by_person_id: paidBy });
  const payer = payerId
    ? { id: payerId, name: people.find((p) => p.id === payerId)?.name ?? '' }
    : undefined;
  const canChoosePayer = type === 'expense' && !locked && !tx?.recurring_template_id;
  const accountId = payer ? null : chosenAccountId;
  const ruleOf = (state: SplitState) => rules.find((r) => r.id === state.ruleId) ?? null;

  const account = accounts.find((a) => a.id === accountId) ?? null;
  const isCard = account?.kind === 'credit_card';
  const isIncome = type === 'income';
  const signed = Math.abs(amount ?? 0) * (!isIncome && refund ? -1 : 1);

  const { parts } = useSplitParts(split, signed);
  const myCents = parts.find((p) => p.is_self)?.amount_cents ?? 0;

  // Fatura já fechada com o valor real (FE-162): a compra entra, mas o total não muda.
  const statements = useCycleStatements(cycleId, {
    enabled: isCard && !readOnly && cycleId !== '',
  });
  const closedStatement = isCard
    ? statements.data?.find((s) => s.account_id === accountId && s.closed_on !== null)
    : undefined;

  // A sugestão manda no ciclo até o usuário escolher um à mão.
  const suggestion = useCycleSuggestion(date, accountId);
  useEffect(() => {
    if (cycleManual || !suggestion.data) return;
    setValue('cycle_id', suggestion.data.cycle?.id ?? '', {
      shouldValidate: formState.isSubmitted,
    });
  }, [suggestion.data, cycleManual, setValue, formState.isSubmitted]);

  const changePayer = (id: string | null) => {
    setValue('paid_by_person_id', id);
    form.clearErrors('paid_by_person_id');
    // A divisão que já estava pronta pode ter alguém de fora: mostra o motivo.
    if (thirdParties(split, ruleOf(split), id).length > 0) setSplitOpen(true);
  };

  const changeType = (next: 'expense' | 'income') => {
    setValue('type', next);
    // "Quem paga" e "Para quem" são o mesmo campo, em sentidos opostos.
    setValue('counterparty_person_id', null);
    if (next === 'income') {
      changePayer(null);
      const chosen = accounts.find((a) => a.id === form.getValues('account_id'));
      if (chosen && NOT_FOR_INCOME.includes(chosen.kind)) setValue('account_id', null);
    }
    const category = categories.find((c) => c.id === form.getValues('category_id'));
    if (category && category.scope !== 'both' && category.scope !== next) {
      setValue('category_id', null);
    }
  };

  const openRecurring = () => {
    const values = form.getValues();
    const month = cycles.find((c) => c.id === values.cycle_id)?.reference_month;
    const date = values.due_date || values.occurred_on;
    const day = date.slice(8, 10);
    onRecurring?.({
      values: {
        type: values.type,
        description: values.description,
        amount_cents: values.amount_cents,
        account_id: values.account_id,
        category_id: values.category_id,
        // No cartão não há "Para quem": quem se paga é a fatura.
        counterparty_person_id: isIncome || !isCard ? values.counterparty_person_id : null,
        day_of_month: day === '' ? '' : String(Number(day)),
        // Vale se, no recorrente, a repetição não for mensal (FE-188).
        next_on: date,
        ...(month ? { starts_on: month.slice(0, 7) } : {}),
      },
      split: isIncome ? MINE : split,
    });
  };

  const handleError = (error: unknown, targetCycleId: string) => {
    if (isApiError(error) && error.code === 'CYCLE_CLOSED') {
      const cycle = cycles.find((c) => c.id === targetCycleId);
      setClosedCycle({ id: targetCycleId, label: cycle?.label ?? '' });
      return;
    }
    if (isApiError(error) && error.details.some((d) => d.issue === 'no_cycle_for_date')) {
      setCycleManual(false);
      setError('cycle_id', { type: 'server', message: errorMessage(error) });
      return;
    }
    if (isApiError(error) && error.details.some((d) => d.issue === 'shares_exceed_amount')) {
      // Valor novo menor que as partes manuais: abre a divisão para corrigir.
      setSplitOpen(true);
      setFormError(errorMessage(error));
      return;
    }
    if (isApiError(error) && error.details.some((d) => d.issue === 'third_party_share')) {
      setSplitOpen(true);
      setFormError(errorMessage(error));
      return;
    }
    if (isApiError(error) && error.details.some((d) => d.issue.startsWith('paid_by_'))) {
      // O servidor pode apontar a conta ou o "já pago", que estão escondidos: o aviso vai no campo.
      setMoreOpen(true);
      setError('paid_by_person_id', { type: 'server', message: errorMessage(error) });
      return;
    }
    if (isApiError(error) && error.details.some((d) => d.field === 'paid_by_person_id')) {
      setMoreOpen(true);
    }
    if (applyFieldErrors(error, setError) > 0) return;
    setFormError(errorMessage(error));
  };

  // Recusado pelo servidor: o motivo aparece onde apareceria se a pessoa tivesse acabado de salvar.
  const showRefusal = useEffectEvent(() => {
    if (queued?.error) handleError(new ApiError(queued.error), queued.body.cycle_id ?? '');
  });
  useEffect(() => {
    const timer = setTimeout(showRefusal);
    return () => clearTimeout(timer);
  }, []);

  const deleteTx = () => {
    if (!tx) return;
    remove.mutate(
      { id: tx.id, cycleId: tx.cycle_id },
      {
        onSuccess: () => {
          setConfirmDelete(false);
          onClose();
          toast.success(t('transactions.edit.deleted', { description: tx.description }), {
            onUndo: () =>
              restore.mutate(tx.id, {
                onSuccess: () =>
                  toast.success(t('transactions.edit.restored', { description: tx.description })),
                onError: (error) => toast.error(errorMessage(error)),
              }),
          });
        },
        onError: (error) => {
          setConfirmDelete(false);
          toast.error(errorMessage(error));
        },
      },
    );
  };

  const save = (another: boolean) =>
    form.handleSubmit(async (values) => {
      setFormError(null);
      setClosedCycle(null);
      const amountCents = Math.abs(values.amount_cents ?? 0) * (values.refund ? -1 : 1);
      if (
        values.type === 'expense' &&
        (splitError(split, amountCents) !== null ||
          thirdParties(split, ruleOf(split), payerOf(values)).length > 0)
      ) {
        setSplitOpen(true);
        return;
      }
      if (tx && initial) {
        const patch = toUpdateTransactionBody(
          values,
          initial,
          {
            now: toSplitBody(split, amountCents, 'edit'),
            before: toSplitBody(initialSplit, tx.amount_cents, 'edit'),
          },
          { isCard, installment: locked },
        );
        if (Object.keys(patch).length === 0) {
          onClose();
          return;
        }
        const overBudget = watchBudgets(values.cycle_id ?? tx.cycle_id);
        try {
          await update.mutateAsync({ id: tx.id, fromCycleId: tx.cycle_id, body: patch });
        } catch (error) {
          handleError(error, values.cycle_id);
          return;
        }
        toast.success(
          withOverruns(
            t('transactions.edit.saved', { description: values.description.trim() }),
            await overBudget(),
          ),
        );
        if (values.type === 'expense') rememberRule(values.category_id, split);
        onClose();
        return;
      }
      const body = toCreateTransactionBody(
        values,
        values.type === 'expense' ? toSplitBody(split, amountCents, 'create') : {},
        { id: draftId.current, isCard },
      );
      const overBudget = watchBudgets(body.cycle_id ?? '');
      let saved: Saved;
      try {
        saved = await create.mutateAsync({ body: { ...body, id: draftId.current }, queued });
      } catch (error) {
        handleError(error, values.cycle_id);
        return;
      }

      const savedId = draftId.current;
      draftId.current = crypto.randomUUID();
      if (saved === 'queued') {
        toast.success(t('outbox.saved'), {
          // Corrigir não se desfaz: desfazer aqui jogaria fora o lançamento inteiro.
          onUndo: queued
            ? undefined
            : () =>
                void discard(savedId).then((removed) => {
                  if (!removed) toast.error(t('outbox.alreadySent'));
                }),
        });
      } else {
        toast.success(
          withOverruns(
            t('transactions.form.saved', { description: body.description }),
            await overBudget(),
          ),
        );
      }
      // Paga por outra pessoa não usa conta, e a receita sem conta pode ter vindo de um cartão que ela
      // não aceita: a última usada continua a mesma.
      if (!payerOf(values) && (values.type === 'expense' || values.account_id !== null))
        writePreference(lastAccountKey(session), values.account_id);
      if (values.type === 'expense') rememberRule(values.category_id, split);
      if (!another) {
        onClose();
        return;
      }
      reset({
        ...values,
        description: '',
        amount_cents: null,
        refund: false,
        due_date: '',
        settled: false,
        counterparty_person_id: null,
        paid_by_person_id: null,
        notes: '',
      });
      // A divisão continua para o próximo (FE-170), à vista, e trocar a categoria não a desfaz.
      const divided = split.mode !== 'mine';
      if (divided) setSplit({ ...split, touched: true });
      setSplitOpen(divided);
      // Depois do reset (e do re-render), o foco volta à Descrição para o próximo.
      setTimeout(() => setFocus('description'), 0);
    });

  // Ctrl/Cmd + Enter de qualquer campo: "Salvar e lançar outro".
  useHotkeys(editing || queued ? [] : [['mod+Enter', () => void save(true)()]], []);

  return (
    <form
      noValidate
      onSubmit={(event) => void save(false)(event)}
      aria-label={t('transactions.form.title')}
    >
      {readOnlyCycle && (
        <ClosedCycleAlert
          cycle={readOnlyCycle}
          message={t('transactions.form.readOnly', { label: readOnlyCycle.label })}
        />
      )}
      <fieldset disabled={readOnly} className={classes.fields}>
        <Stack gap="sm">
          {tx && locked && (
            <Alert color="gray" icon={<IconLock size={16} aria-hidden="true" />}>
              {t('transactions.edit.installment', {
                label: installmentLabel(tx.installment_number ?? 0, tx.installments_count ?? 0),
                plan: tx.installment_plan?.description ?? '',
              })}
            </Alert>
          )}
          {tx?.recurring_template_id && (
            <Alert color="blue" icon={<IconRepeat size={16} aria-hidden="true" />}>
              {t('transactions.edit.recurring')}{' '}
              <Anchor component={Link} to="/cadastros/recorrentes" size="sm">
                {t('transactions.edit.recurringLink')}
              </Anchor>
            </Alert>
          )}
          <SegmentedControl
            disabled={locked}
            aria-label={t('transactions.form.type')}
            value={type}
            onChange={(v) => changeType(v === 'income' ? 'income' : 'expense')}
            data={[
              { value: 'expense', label: t('transactions.form.expense') },
              { value: 'income', label: t('transactions.form.income') },
            ]}
            className={classes.type}
          />

          <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
            <TextInput
              type="date"
              label={t('transactions.form.date')}
              required
              data-autofocus={!readOnly || undefined}
              error={errors.occurred_on?.message}
              {...register('occurred_on')}
            />
            {!payer && (
              <Controller
                control={control}
                name="account_id"
                render={({ field }) => (
                  <AccountPicker
                    label={t('transactions.form.account')}
                    description={isIncome ? t('transactions.form.accountIncomeHint') : undefined}
                    inputWrapperOrder={['label', 'input', 'description', 'error']}
                    excludeKinds={isIncome ? NOT_FOR_INCOME : undefined}
                    disabled={locked}
                    value={field.value}
                    onChange={(id, chosen) => {
                      field.onChange(id);
                      // No cartão, quem se paga é a fatura.
                      if (chosen?.kind === 'credit_card') setValue('counterparty_person_id', null);
                    }}
                    onBlur={field.onBlur}
                    clearable={!readOnly}
                    error={errors.account_id?.message}
                  />
                )}
              />
            )}
          </SimpleGrid>

          <TextInput
            label={t('transactions.form.description')}
            required
            disabled={locked}
            autoComplete="off"
            error={errors.description?.message}
            {...register('description')}
          />

          <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
            <Controller
              control={control}
              name="category_id"
              render={({ field }) => (
                <CategoryPicker
                  label={t('transactions.form.category')}
                  disabled={locked}
                  scope={type}
                  value={field.value}
                  onChange={(id) => {
                    field.onChange(id);
                    if (!isIncome) setSplit((s) => applySuggestion(s, id, rules));
                  }}
                  onBlur={field.onBlur}
                  error={errors.category_id?.message}
                />
              )}
            />
            <Stack gap={4}>
              <Controller
                control={control}
                name="amount_cents"
                render={({ field }) => (
                  <MoneyInput
                    label={t('transactions.form.amount')}
                    required
                    disabled={locked}
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={errors.amount_cents?.message}
                  />
                )}
              />
              {!isIncome && (
                <Checkbox
                  size="sm"
                  label={t('transactions.form.refund')}
                  disabled={locked}
                  description={refund ? t('transactions.form.refundHint') : undefined}
                  {...register('refund')}
                />
              )}
            </Stack>
          </SimpleGrid>

          {/* Do dinheiro que entra ou sai com uma pessoa (FE-127), à vista desde a FE-136. */}
          {!payer && (!locked || tx?.counterparty_person_id) && (
            <Controller
              control={control}
              name="counterparty_person_id"
              render={({ field }) => (
                <PersonPicker
                  label={t(
                    isIncome ? 'transactions.form.counterparty' : 'transactions.form.beneficiary',
                  )}
                  description={t(
                    isIncome
                      ? 'transactions.form.counterpartyHint'
                      : isCard
                        ? 'transactions.form.beneficiaryOnCard'
                        : 'transactions.form.beneficiaryHint',
                  )}
                  inputWrapperOrder={['label', 'input', 'description', 'error']}
                  disabled={locked || (isCard && !isIncome)}
                  excludeSelf
                  clearable={!readOnly}
                  value={field.value}
                  onChange={(id) => field.onChange(id)}
                  error={errors.counterparty_person_id?.message}
                />
              )}
            />
          )}

          {payer &&
            splitError(split, signed) === null &&
            thirdParties(split, ruleOf(split), payer.id).length === 0 && (
              <DebtSentence name={payer.name} myCents={amount === null ? null : myCents} />
            )}
          {!editing && !payer && !isCard && !settled && (
            <Text size="sm" c="dimmed">
              {t(isIncome ? 'transactions.form.unsettledIncome' : 'transactions.form.unsettled')}
            </Text>
          )}

          <CycleSuggestionField
            value={cycleId}
            onChange={(id) => {
              setCycleManual(true);
              setValue('cycle_id', id, { shouldValidate: true });
            }}
            suggestion={suggestion.data}
            manual={cycleManual}
            onCreateCycle={onCreateCycle}
            error={errors.cycle_id?.message}
            disabled={locked}
          />
          {closedStatement && (
            <Text size="sm" c="dimmed" role="status">
              {t('transactions.form.closedStatement', {
                value: formatMoney(closedStatement.amount_cents),
              })}
            </Text>
          )}

          {!isIncome && !locked && (
            <div>
              {!readOnly && (
                <Button
                  variant={split.mode === 'mine' ? 'default' : 'light'}
                  size="compact-sm"
                  aria-expanded={splitOpen}
                  onClick={() => setSplitOpen((v) => !v)}
                >
                  {splitOpen ? t('transactions.form.splitHide') : t('transactions.form.split')}
                </Button>
              )}
              <Collapse expanded={splitOpen} mt={splitOpen ? 'xs' : 0}>
                {splitOpen && (
                  <SplitEditor
                    amountCents={amount === null ? null : signed}
                    value={split}
                    onChange={setSplit}
                    payer={payer}
                  />
                )}
              </Collapse>
            </div>
          )}

          <div>
            {!readOnly && (
              <UnstyledButton
                className={classes.moreToggle}
                aria-expanded={moreOpen}
                onClick={() => setMoreOpen((v) => !v)}
              >
                <IconChevronDown
                  size={16}
                  aria-hidden="true"
                  className={classes.chevron}
                  data-open={moreOpen || undefined}
                />
                {t('transactions.form.more')}
              </UnstyledButton>
            )}
            <Collapse expanded={moreOpen}>
              <Stack gap="sm" pt="xs">
                <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
                  {canChoosePayer && (
                    <PersonPicker
                      label={t('transactions.form.paidBy')}
                      // Arquivada não está nas opções: o nome aparece no lugar.
                      placeholder={payer?.name}
                      allowDeselect={false}
                      value={paidBy ?? self?.id ?? null}
                      onChange={(id, person) => changePayer(person?.is_self ? null : id)}
                      error={errors.paid_by_person_id?.message}
                    />
                  )}
                  <TextInput
                    type="date"
                    label={t('transactions.form.dueDate')}
                    disabled={locked}
                    error={errors.due_date?.message}
                    {...register('due_date')}
                  />
                </SimpleGrid>
                {!isCard && !locked && !payer && (
                  <Checkbox
                    disabled={tx !== undefined && tx !== null && settledWithPerson(tx)}
                    description={
                      tx && settledWithPerson(tx)
                        ? t('transactions.form.settledWithPerson')
                        : undefined
                    }
                    label={t(
                      isIncome ? 'transactions.form.settledIncome' : 'transactions.form.settled',
                    )}
                    checked={settled ?? tx?.is_settled ?? false}
                    onChange={(event) => setValue('settled', event.currentTarget.checked)}
                  />
                )}
                <Textarea
                  label={t('transactions.form.notes')}
                  autosize
                  minRows={2}
                  error={errors.notes?.message}
                  {...register('notes')}
                />
              </Stack>
            </Collapse>
          </div>

          {closedCycle && (
            <ClosedCycleAlert
              role="alert"
              cycle={closedCycle}
              message={t('transactions.form.closed', { label: closedCycle.label })}
              onReopened={() => setClosedCycle(null)}
            />
          )}
          {formError && (
            <Alert color="red" role="alert">
              {formError}
            </Alert>
          )}

          {!readOnly && (
            <Group justify="space-between" gap="sm" mt="xs">
              {tx && !locked ? (
                <Button
                  variant="subtle"
                  color="red"
                  leftSection={<IconTrash size={16} aria-hidden="true" />}
                  onClick={() => setConfirmDelete(true)}
                >
                  {t('transactions.edit.delete')}
                </Button>
              ) : queued ? (
                <Button
                  variant="subtle"
                  color="red"
                  leftSection={<IconTrash size={16} aria-hidden="true" />}
                  onClick={() => {
                    onClose();
                    void discardWithUndo(queued);
                  }}
                >
                  {t('outbox.discard')}
                </Button>
              ) : !editing ? (
                <Group gap={0} ml={-10}>
                  {onInstallments && (
                    <Button
                      variant="subtle"
                      size="compact-md"
                      onClick={() =>
                        onInstallments({
                          type,
                          counterparty_person_id:
                            isIncome || (!isCard && !payer)
                              ? form.getValues('counterparty_person_id')
                              : null,
                          description: form.getValues('description'),
                          account_id: isIncome ? null : form.getValues('account_id'),
                          category_id: form.getValues('category_id'),
                          amount_cents: form.getValues('amount_cents'),
                        })
                      }
                    >
                      {t('transactions.form.isInstallment')}
                    </Button>
                  )}
                  {/* Estorno e conta paga por outra pessoa não se repetem sozinhos. */}
                  {onRecurring && !payer && (isIncome || !refund) && (
                    <Button variant="subtle" size="compact-md" onClick={openRecurring}>
                      {t('transactions.form.isRecurring')}
                    </Button>
                  )}
                </Group>
              ) : (
                <span />
              )}
              <Group gap="sm">
                {!editing && !queued && (
                  <Button
                    variant="default"
                    onClick={() => void save(true)()}
                    loading={create.isPending}
                    title={t('transactions.form.saveAnotherHint')}
                  >
                    {t('transactions.form.saveAnother')}
                  </Button>
                )}
                <Button type="submit" loading={create.isPending || update.isPending}>
                  {t('transactions.form.save')}
                </Button>
              </Group>
            </Group>
          )}
        </Stack>
      </fieldset>
      {tx && (
        <ConfirmDialog
          opened={confirmDelete}
          danger
          title={t('transactions.edit.deleteTitle')}
          message={t('transactions.edit.deleteMessage', {
            description: tx.description,
            amount: formatMoney(tx.amount_cents),
          })}
          confirmLabel={t('transactions.edit.delete')}
          loading={remove.isPending}
          onConfirm={deleteTx}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </form>
  );
}
