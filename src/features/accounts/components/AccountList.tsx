import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type UniqueIdentifier,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ActionIcon, Badge, Button, Group, Stack, Text, Title, Tooltip } from '@mantine/core';
import { IconGripVertical, IconPencil } from '@tabler/icons-react';
import { useId, type CSSProperties, type ReactNode } from 'react';
import { ArchiveAction } from '@/components/registry/ArchiveAction';
import { MoneyText } from '@/components/MoneyText';
import { t } from '@/i18n/pt-BR';
import { colorOrNeutral } from '@/lib/color';
import type { InstallmentPlan } from '@/features/installments/types';
import { loanDetail, loanWithoutPlans } from '../loan';
import { ACCOUNT_GROUPS, byAccountOrder } from '../order';
import type { Account } from '../types';
import classes from './AccountList.module.css';

export interface AccountListProps {
  /** Contas a mostrar (já filtradas pela busca e pelo "Mostrar arquivados"). */
  accounts: Account[];
  /** Parcelamentos, para dizer se o empréstimo já entra nas despesas (FE-124). */
  plans: InstallmentPlan[] | undefined;
  canEdit: boolean;
  /** Arrastar ligado (desligado durante a busca). */
  sortable: boolean;
  onEdit: (account: Account) => void;
  /** "Informar parcelas" de um empréstimo que não tem nenhuma. */
  onFillLoan: (account: Account) => void;
  onArchive: (account: Account) => Promise<unknown>;
  onRestore: (account: Account) => Promise<unknown>;
  /** Soltou `activeId` no lugar de `overId` (mesmo grupo). */
  onMove: (activeId: string, overId: string) => void;
}

/**
 * Lista de contas agrupada por tipo (FE-020): Cartões de crédito, Contas, Empréstimos e Outros.
 * As ativas se reordenam arrastando pela alça (ou pelo teclado: espaço, setas, espaço); as
 * arquivadas vêm no fim do grupo, com "Restaurar".
 */
export function AccountList(props: AccountListProps) {
  return (
    <Stack gap="xl">
      {ACCOUNT_GROUPS.map((group) => {
        const items = props.accounts.filter((a) => group.kinds.includes(a.kind));
        if (items.length === 0) return null;
        return <AccountGroup key={group.id} title={t(group.label)} items={items} {...props} />;
      })}
    </Stack>
  );
}

function AccountGroup({
  title,
  items,
  plans,
  canEdit,
  sortable,
  onEdit,
  onFillLoan,
  onArchive,
  onRestore,
  onMove,
}: AccountListProps & { title: string; items: Account[] }) {
  const headingId = useId();
  const active = items.filter((a) => a.archived_at === null).sort(byAccountOrder);
  const archived = items.filter((a) => a.archived_at !== null).sort(byAccountOrder);
  const draggable = canEdit && sortable && active.length > 1;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const nameOf = (id: UniqueIdentifier) => active.find((a) => a.id === id)?.name ?? '';
  const positionOf = (id: UniqueIdentifier | undefined) => active.findIndex((a) => a.id === id) + 1;
  const total = active.length;
  const announcements: Announcements = {
    onDragStart: ({ active: a }) =>
      t('accounts.order.picked', { name: nameOf(a.id), position: positionOf(a.id), total }),
    onDragOver: ({ active: a, over }) =>
      over
        ? t('accounts.order.moved', { name: nameOf(a.id), position: positionOf(over.id), total })
        : undefined,
    onDragEnd: ({ active: a, over }) =>
      t('accounts.order.dropped', {
        name: nameOf(a.id),
        position: positionOf(over?.id ?? a.id),
        total,
      }),
    onDragCancel: ({ active: a }) => t('accounts.order.cancelled', { name: nameOf(a.id) }),
  };

  const handleDragEnd = ({ active: a, over }: DragEndEvent) => {
    if (over && a.id !== over.id) onMove(String(a.id), String(over.id));
  };

  const rowProps = { plans, canEdit, onEdit, onFillLoan, onArchive, onRestore };

  return (
    <section aria-labelledby={headingId} className={classes.group}>
      <Group gap="xs" align="baseline">
        <Title order={2} size="h5" id={headingId}>
          {title}
        </Title>
        <Text size="sm" c="dimmed" aria-hidden="true">
          {active.length}
        </Text>
      </Group>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
        accessibility={{
          announcements,
          screenReaderInstructions: { draggable: t('accounts.order.instructions') },
        }}
      >
        <SortableContext items={active.map((a) => a.id)} strategy={verticalListSortingStrategy}>
          <ul className={classes.list} aria-labelledby={headingId}>
            {active.map((account) => (
              <SortableRow key={account.id} account={account} draggable={draggable} {...rowProps} />
            ))}
            {archived.map((account) => (
              <AccountRow key={account.id} account={account} {...rowProps} />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
    </section>
  );
}

interface RowProps {
  account: Account;
  plans: InstallmentPlan[] | undefined;
  canEdit: boolean;
  onEdit: (account: Account) => void;
  onFillLoan: (account: Account) => void;
  onArchive: (account: Account) => Promise<unknown>;
  onRestore: (account: Account) => Promise<unknown>;
}

function SortableRow({ draggable, ...props }: RowProps & { draggable: boolean }) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: props.account.id, disabled: !draggable });
  const style: CSSProperties = { transform: CSS.Translate.toString(transform), transition };
  return (
    <AccountRow
      {...props}
      rowRef={setNodeRef}
      style={style}
      dragging={isDragging}
      handle={
        draggable ? (
          <ActionIcon
            ref={setActivatorNodeRef}
            variant="subtle"
            color="gray"
            className={classes.handle}
            {...attributes}
            {...listeners}
            aria-label={t('accounts.order.handle', { name: props.account.name })}
          >
            <IconGripVertical size={18} aria-hidden="true" />
          </ActionIcon>
        ) : undefined
      }
    />
  );
}

function AccountRow({
  account,
  plans,
  canEdit,
  onEdit,
  onFillLoan,
  onArchive,
  onRestore,
  rowRef,
  style,
  dragging = false,
  handle,
}: RowProps & {
  rowRef?: (node: HTMLElement | null) => void;
  style?: CSSProperties;
  dragging?: boolean;
  handle?: ReactNode;
}) {
  const archived = account.archived_at !== null;
  const card = account.kind === 'credit_card';
  const color = colorOrNeutral(account.color);

  const installment = loanDetail(account, plans);
  const missing = loanWithoutPlans(account, plans);

  let days: string | null = null;
  if (card && account.closing_day !== null && account.due_day !== null) {
    days = t('accounts.cardDays', { closing: account.closing_day, due: account.due_day });
  } else if (account.due_day !== null && (card || account.kind === 'loan')) {
    days = t('accounts.dueOnly', { due: account.due_day });
  }

  return (
    <li
      ref={rowRef}
      className={classes.row}
      style={{ ...style, '--account-color': color } as CSSProperties}
      data-dragging={dragging || undefined}
      data-archived={archived || undefined}
    >
      {handle ?? <span className={classes.handleSpacer} />}
      <span className={card ? classes.card : classes.dot} aria-hidden="true" />
      <div className={classes.body}>
        <Group gap={8} wrap="nowrap">
          <Text fw={600} truncate>
            {account.name}
          </Text>
          {archived && (
            <Badge size="sm" variant="light" color="gray" radius="sm" tt="none">
              {t('registry.archived')}
            </Badge>
          )}
        </Group>
        {account.institution && (
          <Text size="sm" c="dimmed" truncate>
            {account.institution}
          </Text>
        )}
        {installment && (
          <Text size="sm" c="dimmed">
            {installment}
          </Text>
        )}
        {missing && (
          <Group gap="xs" mt={2}>
            <Text size="sm" c="orange.8">
              {t('accounts.loan.missing')}
            </Text>
            {canEdit && (
              <Button
                size="compact-sm"
                variant="light"
                aria-label={t('accounts.loan.fillFor', { name: account.name })}
                onClick={() => onFillLoan(account)}
              >
                {t('accounts.loan.fillAction')}
              </Button>
            )}
          </Group>
        )}
      </div>
      {(days || (card && account.credit_limit_cents !== null)) && (
        <div className={classes.meta}>
          {days && <Text size="sm">{days}</Text>}
          {card && account.credit_limit_cents !== null && (
            <Text size="xs" c="dimmed">
              {t('accounts.limitLabel')} <MoneyText cents={account.credit_limit_cents} />
            </Text>
          )}
        </div>
      )}
      {canEdit && (
        <Group gap={2} wrap="nowrap">
          {!archived && (
            <Tooltip label={t('registry.edit', { name: account.name })}>
              <ActionIcon
                variant="subtle"
                color="gray"
                aria-label={t('registry.edit', { name: account.name })}
                onClick={() => onEdit(account)}
              >
                <IconPencil size={18} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
          )}
          <ArchiveAction
            name={account.name}
            archived={archived}
            onArchive={() => onArchive(account)}
            onRestore={() => onRestore(account)}
          />
        </Group>
      )}
    </li>
  );
}
