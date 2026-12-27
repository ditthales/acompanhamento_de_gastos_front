import {
  Alert,
  Button,
  Center,
  Checkbox,
  Group,
  Loader,
  Modal,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { useState, type FormEvent } from 'react';
import { errorMessage, isApiError } from '@/api/errors';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { MoneyInput } from '@/components/MoneyInput';
import { toast } from '@/components/Toast';
import { useSession } from '@/features/auth/session';
import type { Statement, StatementClosePreview } from '@/features/cycles/types';
import { useCycleStatements } from '@/features/transactions/hooks/useStatements';
import { t } from '@/i18n/pt-BR';
import { formatDate, todayIn } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { useOffline } from '@/lib/useOffline';
import { useClosePreview, useCloseStatement } from '../hooks/useCloseStatement';
import { projectedAfter } from '../lib/close-statement';
import classes from './CloseStatementDialog.module.css';

/** A fatura, como o checklist e a lista de lançamentos a conhecem. */
export interface StatementRef {
  id: string;
  label: string;
}

interface DialogProps {
  statement: StatementRef | null;
  cycleId: string;
  onClose: () => void;
}

/**
 * "Fechar fatura" (FE-162, D-044): a data e o valor em que ela fechou de verdade, com a diferença para os
 * lançamentos antes de salvar. Também corrige um fechamento já informado.
 */
export function CloseStatementDialog({ statement, cycleId, onClose }: DialogProps) {
  return (
    <Modal
      opened={statement !== null}
      onClose={onClose}
      title={statement && t('statements.close.title', { label: statement.label })}
      closeButtonProps={{ 'aria-label': t('actions.close') }}
      centered
    >
      {statement && (
        <Loaded key={statement.id} id={statement.id} cycleId={cycleId} onClose={onClose} />
      )}
    </Modal>
  );
}

function Loaded({ id, cycleId, onClose }: { id: string; cycleId: string; onClose: () => void }) {
  const statements = useCycleStatements(cycleId);
  const statement = statements.data?.find((s) => s.id === id);
  if (statement) return <Form statement={statement} cycleId={cycleId} onClose={onClose} />;
  if (statements.isError) return <Text role="alert">{errorMessage(statements.error)}</Text>;
  return (
    <Center py="lg">
      <Loader aria-label={t('app.loading')} />
    </Center>
  );
}

function Form({
  statement,
  cycleId,
  onClose,
}: {
  statement: Statement;
  cycleId: string;
  onClose: () => void;
}) {
  const timeZone = useSession().user?.timezone;
  const offline = useOffline();
  const close = useCloseStatement();
  // Como estava ao abrir: serve de valor inicial e para o "Desfazer".
  const [before] = useState(statement);
  const [today] = useState(() => todayIn(timeZone));
  const [closedOn, setClosedOn] = useState(
    () =>
      before.closed_on ??
      (before.closing_date && before.closing_date < today ? before.closing_date : today),
  );
  /** `undefined`: ainda não mexeu, e o campo acompanha a soma dos lançamentos. */
  const [typed, setTyped] = useState<number | null | undefined>(
    before.closed_on === null ? undefined : before.amount_cents,
  );
  /** O que a pessoa marcou ou desmarcou; o resto segue o padrão. */
  const [choices, setChoices] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [submitted, setSubmitted] = useState(false);

  const future = closedOn > today;
  const preview = useClosePreview(statement, cycleId, future ? '' : closedOn);
  // Com a data recusada, a prévia que ficou na tela é de outra data.
  const data = closedOn === '' || future || preview.isError ? undefined : preview.data;

  // Quem corrige o valor já decidiu sobre as compras que ficaram: elas não voltam marcadas.
  const byDefault = closedOn !== before.closed_on;
  const moving = new Set(
    [...(data?.leaving ?? []), ...(data?.entering ?? [])]
      .filter((p) => p.can_move && (choices.get(p.id) ?? byDefault))
      .map((p) => p.id),
  );
  const projected = data ? projectedAfter(data, moving) : statement.projected_cents;
  const amount = typed === undefined ? projected : typed;
  const difference = amount === null ? null : amount - projected;

  const dateError =
    closedOn === ''
      ? submitted && t('validation.date')
      : future
        ? t('statements.close.future')
        : closedOnError(close.error) || closedOnError(preview.error);
  const failure = [close.error, preview.error].find((error) => error && !closedOnError(error));
  const ready = data !== undefined && !preview.isPlaceholderData;

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (!ready || amount === null || offline || close.isPending) return;
    close.mutate(
      {
        id: statement.id,
        body: {
          closed_on: closedOn,
          closed_amount_cents: amount,
          move_transaction_ids: [...moving],
        },
      },
      {
        onSuccess: (saved) => {
          const undo = () =>
            close.mutate(
              {
                id: before.id,
                body:
                  before.closed_on === null
                    ? null
                    : {
                        closed_on: before.closed_on,
                        closed_amount_cents: before.amount_cents,
                        move_transaction_ids: [],
                      },
              },
              { onError: (error) => toast.error(errorMessage(error)) },
            );
          toast.success(
            t('statements.close.saved', {
              label: saved.account_name,
              value: formatMoney(saved.amount_cents),
            }),
            // Reabrir não traz de volta as compras que mudaram de fatura.
            moving.size === 0 ? { onUndo: undo } : {},
          );
          onClose();
        },
      },
    );
  };

  const toggle = (id: string, checked: boolean) =>
    setChoices((current) => new Map(current).set(id, checked));

  return (
    <form noValidate onSubmit={onSubmit}>
      <Stack gap="md">
        <Text size="sm">{t('statements.close.body')}</Text>
        {offline && <Alert color="yellow">{t('statements.close.offline')}</Alert>}
        {!offline && failure && (
          <Alert color="red" role="alert">
            {errorMessage(failure)}
          </Alert>
        )}
        <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
          <TextInput
            type="date"
            label={t('statements.close.date')}
            description={
              before.closing_date
                ? t('statements.close.expected', { date: formatDate(before.closing_date) })
                : undefined
            }
            inputWrapperOrder={['label', 'input', 'description', 'error']}
            max={today}
            value={closedOn}
            onChange={(event) => {
              close.reset();
              setClosedOn(event.currentTarget.value);
            }}
            error={dateError || undefined}
            data-autofocus
            required
          />
          <MoneyInput
            label={t('statements.close.amount')}
            value={amount}
            onChange={setTyped}
            allowNegative
            compactPreview
            error={submitted && amount === null ? t('statements.close.noAmount') : undefined}
            required
          />
        </SimpleGrid>
        <Text size="xs" c="dimmed">
          {t('statements.close.amountHint')}
        </Text>
        {data && (
          <>
            <Purchases
              title={t('statements.close.leaving')}
              hint={
                data.leaving.every((p) => p.can_move)
                  ? t('statements.close.leavingHint')
                  : t('statements.close.stuck')
              }
              items={data.leaving}
              moving={moving}
              onToggle={toggle}
              moveLabel="statements.close.moveOut"
            />
            <Purchases
              title={t('statements.close.entering')}
              hint={t('statements.close.enteringHint')}
              items={data.entering}
              moving={moving}
              onToggle={toggle}
              moveLabel="statements.close.moveIn"
            />
          </>
        )}
        <p
          role="status"
          className={classes.difference}
          data-different={difference || undefined}
          style={{ margin: 0 }}
        >
          {difference !== null && describeDifference(difference)}
        </p>
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            {t('actions.cancel')}
          </Button>
          <Button
            type="submit"
            loading={close.isPending}
            disabled={offline || (closedOn !== '' && !ready)}
          >
            {t(before.closed_on === null ? 'statements.close.confirm' : 'statements.close.save')}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

function describeDifference(cents: number): string {
  if (cents === 0) return t('statements.close.same');
  return t(cents > 0 ? 'statements.close.more' : 'statements.close.less', {
    value: formatMoney(Math.abs(cents)),
  });
}

/** Por que o servidor recusou a data; `null` se o erro é outro. */
function closedOnError(error: unknown): string | null {
  if (!isApiError(error)) return null;
  const issue = error.details.find((d) => d.field === 'closed_on')?.issue;
  switch (issue) {
    case undefined:
      return null;
    case 'must not be in the future':
      return t('statements.close.future');
    case 'must be before due_date':
      return t('statements.close.afterDue');
    case 'must be after the previous statement closing':
      return t('statements.close.beforePrevious');
    default:
      return t('validation.date');
  }
}

function Purchases({
  title,
  hint,
  items,
  moving,
  onToggle,
  moveLabel,
}: {
  title: string;
  hint: string;
  items: StatementClosePreview['leaving'];
  moving: ReadonlySet<string>;
  onToggle: (id: string, checked: boolean) => void;
  moveLabel: 'statements.close.moveOut' | 'statements.close.moveIn';
}) {
  if (items.length === 0) return null;
  return (
    <fieldset className={classes.group}>
      <legend className={classes.legend}>{title}</legend>
      <span className={classes.hint}>{hint}</span>
      <ul className={classes.list}>
        {items.map((p) => {
          const date = formatDate(p.occurred_on);
          return (
            <li key={p.id} className={classes.row}>
              {p.can_move ? (
                <Checkbox
                  checked={moving.has(p.id)}
                  onChange={(event) => onToggle(p.id, event.currentTarget.checked)}
                  aria-label={t(moveLabel, { description: p.description, date })}
                  label={p.description}
                  description={date}
                  classNames={{ label: classes.name }}
                />
              ) : (
                <span className={classes.name}>
                  {p.description} <span className={classes.hint}>{date}</span>
                </span>
              )}
              <span className={classes.amount}>{formatMoney(p.amount_cents)}</span>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}

/** "Reabrir fatura" (FE-162): volta à soma dos lançamentos e à data prevista. */
export function ReopenStatementDialog({
  statement,
  paid,
  onClose,
}: Omit<DialogProps, 'cycleId'> & {
  /** Há pagamento registrado, que continua depois de reabrir. */
  paid: boolean;
}) {
  const reopen = useCloseStatement();
  const offline = useOffline();
  return (
    <ConfirmDialog
      opened={statement !== null}
      title={t('statements.reopen.title', { label: statement?.label ?? '' })}
      message={
        offline
          ? t('statements.close.offline')
          : `${t('statements.reopen.body')}${paid ? ` ${t('statements.reopen.paid')}` : ''}`
      }
      confirmLabel={t('statements.reopen.confirm')}
      confirmDisabled={offline}
      loading={reopen.isPending}
      danger={false}
      onConfirm={() => {
        if (!statement) return;
        reopen.mutate(
          { id: statement.id, body: null },
          {
            onSuccess: () => toast.success(t('statements.reopen.done', { label: statement.label })),
            onError: (error) => toast.error(errorMessage(error)),
            onSettled: onClose,
          },
        );
      }}
      onCancel={onClose}
    />
  );
}
