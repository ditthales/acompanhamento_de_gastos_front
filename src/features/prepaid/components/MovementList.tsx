import { Button, Modal, Skeleton, Stack, Text, Title, UnstyledButton } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useId, useState } from 'react';
import { errorMessage } from '@/api/errors';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { BackCloses } from '@/components/registry/BackCloses';
import { toast } from '@/components/Toast';
import { useSession } from '@/features/auth/session';
import { t } from '@/i18n/pt-BR';
import { formatMonth, todayIn } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { usePrepaidMovements } from '../api';
import { isEditable, prepaidErrors, usePrepaidMovement } from '../hooks/usePrepaidMovement';
import { dayMonth } from '../lib/status';
import type { PrepaidCard, PrepaidMovement } from '../types';
import classes from './MovementList.module.css';
import { PrepaidMovementForm } from './PrepaidMovementForm';

/** O que a linha mostra, com o que a página do espaço e a de quem só vê têm em comum. */
export type MovementLine = Pick<
  PrepaidMovement,
  'id' | 'kind' | 'amount_cents' | 'occurred_on' | 'description'
>;

/** Os lançamentos chegam do mais novo para o mais antigo: basta cortar onde o mês muda. */
function byMonth<T extends MovementLine>(movements: readonly T[]): [month: string, items: T[]][] {
  const groups: [string, T[]][] = [];
  for (const movement of movements) {
    const month = movement.occurred_on.slice(0, 7);
    const last = groups.at(-1);
    if (last?.[0] === month) last[1].push(movement);
    else groups.push([month, [movement]]);
  }
  return groups;
}

function Line({ movement: m }: { movement: MovementLine }) {
  const kind = t(`prepaid.kinds.${m.kind}`);
  return (
    <>
      <span className={classes.what}>{m.description ?? kind}</span>
      <span
        className={classes.amount}
        data-in={(m.amount_cents > 0 && m.kind !== 'opening') || undefined}
      >
        {/* O saldo inicial não entrou nem saiu: é de onde a conta parte. */}
        {formatMoney(m.amount_cents, { sign: m.kind === 'opening' ? 'auto' : 'always' })}
      </span>
      <span className={classes.when}>
        {m.description
          ? t('prepaid.movements.when', { kind, date: dayMonth(m.occurred_on) })
          : dayMonth(m.occurred_on)}
      </span>
    </>
  );
}

/** Os lançamentos por mês, em listas. Com `onOpen`, cada um que dá para mudar vira um botão. */
export function MovementMonths<T extends MovementLine>({
  movements,
  onOpen,
}: {
  movements: readonly T[];
  onOpen?: (movement: T) => void;
}) {
  const id = useId();
  return byMonth(movements).map(([month, items]) => (
    <Stack key={month} gap={6}>
      <Title order={3} size="h6" c="dimmed" fw={500} id={`${id}-${month}`}>
        {formatMonth(`${month}-01`)}
      </Title>
      <ul className={classes.list} aria-labelledby={`${id}-${month}`}>
        {items.map((m) => (
          <li key={m.id}>
            {onOpen && m.kind !== 'opening' ? (
              <UnstyledButton className={classes.item} onClick={() => onOpen(m)}>
                <Line movement={m} />
              </UnstyledButton>
            ) : (
              <div className={classes.item}>
                <Line movement={m} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </Stack>
  ));
}

/**
 * O que entrou e saiu do cartão (FE-166). Tocar num gasto ou recarga corrige ou apaga; num ajuste, só
 * apaga. O saldo inicial não abre.
 */
export function MovementList({ card, canEdit }: { card: PrepaidCard; canEdit: boolean }) {
  const query = usePrepaidMovements(card.id);
  const { user } = useSession();
  const { erase, removing } = usePrepaidMovement(card);
  const small = useMediaQuery('(max-width: 40em)');
  const [opened, setOpened] = useState<PrepaidMovement | null>(null);
  const titleId = useId();
  const editing = opened && isEditable(opened) ? opened : null;
  const adjustment = opened && !isEditable(opened) ? opened : null;
  const close = () => setOpened(null);

  const onDeleteAdjustment = async () => {
    try {
      await erase(adjustment!);
    } catch (error) {
      toast.error(errorMessage(error, prepaidErrors));
    } finally {
      close();
    }
  };

  let content;
  if (query.data) {
    content = <MovementMonths movements={query.data} onOpen={canEdit ? setOpened : undefined} />;
  } else if (query.isLoadingError) {
    content = (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('prepaid.movements.loadError')} {errorMessage(query.error)}
        </Text>
        <Button variant="default" onClick={() => void query.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  } else {
    content = (
      <Stack gap="xs" role="status" aria-label={t('app.loading')}>
        <Skeleton height={48} />
        <Skeleton height={48} />
      </Stack>
    );
  }

  return (
    <Stack component="section" gap="md" aria-labelledby={titleId}>
      <Title order={2} size="h4" id={titleId}>
        {t('prepaid.movements.title')}
      </Title>
      {content}
      {query.hasNextPage && (
        <Button
          variant="default"
          style={{ alignSelf: 'center' }}
          loading={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {t('prepaid.movements.more')}
        </Button>
      )}
      {small && editing && <BackCloses onBack={close} />}
      <Modal
        opened={editing !== null}
        onClose={close}
        title={
          editing &&
          t(editing.kind === 'topup' ? 'prepaid.movement.editTopup' : 'prepaid.movement.editSpend')
        }
        fullScreen={small}
        closeButtonProps={{ 'aria-label': t('actions.close') }}
      >
        {editing && (
          <PrepaidMovementForm
            key={editing.id}
            card={card}
            kind={editing.kind}
            movement={editing}
            today={todayIn(user?.timezone)}
            onClose={close}
          />
        )}
      </Modal>
      <ConfirmDialog
        opened={adjustment !== null}
        title={t('prepaid.movements.deleteAdjustment')}
        message={
          adjustment
            ? t('prepaid.movements.deleteAdjustmentBody', {
                balance: formatMoney(card.balance_cents - adjustment.amount_cents),
              })
            : ''
        }
        confirmLabel={t('prepaid.movement.delete')}
        loading={removing}
        onConfirm={() => void onDeleteAdjustment()}
        onCancel={close}
      />
    </Stack>
  );
}
