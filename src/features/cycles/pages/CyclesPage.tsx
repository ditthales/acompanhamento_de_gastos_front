import {
  ActionIcon,
  Alert,
  Anchor,
  Button,
  Center,
  Group,
  Skeleton,
  Stack,
  Text,
  Menu,
  Title,
} from '@mantine/core';
import {
  IconCalendarPlus,
  IconDotsVertical,
  IconLock,
  IconLockOpen,
  IconPencil,
  IconPlayerPlay,
  IconPlus,
  IconPrinter,
  IconTrash,
} from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { errorMessage } from '@/api/errors';
import { CycleBadge } from '@/components/CycleBadge';
import { DataTable, type DataColumn } from '@/components/DataTable';
import { EmptyState } from '@/components/EmptyState';
import { useCan } from '@/features/auth/guards';
import { useWorkspace } from '@/features/workspace/api';
import { t, type MessageKey } from '@/i18n/pt-BR';
import { cycleBadge, formatDate, type CycleBadgeKind } from '@/lib/dates';
import { useCycle, useCycleList } from '../api';
import { CycleBalance } from '../components/CycleBalance';
import { CyclePdfDialog } from '../components/CyclePdfDialog';
import {
  CycleStatusDialog,
  type CycleStatusAction,
  type CycleStatusRequest,
} from '../components/CycleStatusDialog';
import { DeleteCycleDialog } from '../components/DeleteCycleDialog';
import { EditCycleDialog } from '../components/EditCycleDialog';
import { NEW_CYCLE_DIALOG } from '../components/NewCycleDialog';
import type { Cycle, UpdatedCycle } from '../types';

const cyclePath = (id: string) => `/ciclos/${encodeURIComponent(id)}`;

/**
 * A ação de status de cada selo (FE-032): atual → Fechar; planejado futuro → Tornar atual;
 * reaberto → Fechar de novo (não "Tornar atual", decidido na issue); fechado → Reabrir.
 */
const STATUS_ACTION: Record<
  CycleBadgeKind,
  { action: CycleStatusAction; label: MessageKey; icon: typeof IconLock }
> = {
  current: { action: 'close', label: 'cycles.status.close.action', icon: IconLock },
  planned: { action: 'open', label: 'cycles.status.makeCurrent.action', icon: IconPlayerPlay },
  reopened: { action: 'close', label: 'cycles.status.close.actionAgain', icon: IconLock },
  closed: { action: 'reopen', label: 'cycles.reopen.action', icon: IconLockOpen },
};

/**
 * `/ciclos` (FE-030): todas as "abas", do mais novo para o mais antigo, com período, selo, saldo
 * projetado (consultado só quando a linha aparece) e as ações: "Abrir painel" e o menu com "PDF do
 * ciclo" (FE-179) e, para `editor`, Editar, a ação de status (FE-032) e, no planejado, Excluir (FE-139).
 * "Novo ciclo" abre o diálogo de FE-031 pela URL.
 */
export function CyclesPage() {
  const list = useCycleList();
  const workspace = useWorkspace();
  const canEdit = useCan('editor');
  const [editing, setEditing] = useState<Cycle | null>(null);
  const [outside, setOutside] = useState<UpdatedCycle | null>(null);
  const [statusRequest, setStatusRequest] = useState<CycleStatusRequest | null>(null);
  const [deleting, setDeleting] = useState<Cycle | null>(null);
  // O ciclo continua aqui depois de fechar, para o diálogo não esvaziar enquanto some.
  const [printing, setPrinting] = useState<{ cycle: Cycle; opened: boolean } | null>(null);
  const [, setParams] = useSearchParams();
  const openNew = () => setParams({ dialog: NEW_CYCLE_DIALOG });

  const cycles = useMemo(() => list.data ?? [], [list.data]);
  // Montado antes de abrir: é assim que o foco volta para o menu na primeira vez.
  const printed = printing?.cycle ?? cycles[0];
  const openId = workspace.data?.open_cycle_id ?? null;
  const openInList = cycles.find((c) => c.status === 'open');
  // O ciclo atual pode estar além das páginas carregadas: busca só para comparar o mês.
  const openFallback = useCycle(list.data && !openInList ? openId : null);
  const openCycle = openInList ?? openFallback.data ?? null;

  const onSaved = (updated: UpdatedCycle) =>
    setOutside(updated.transactions_outside_range > 0 ? updated : null);

  const columns: DataColumn<Cycle>[] = [
    {
      key: 'label',
      header: t('cycles.list.columns.label'),
      render: (c) => (
        <Anchor component={Link} to={cyclePath(c.id)} fw={600} c="inherit">
          {c.label}
        </Anchor>
      ),
    },
    {
      key: 'period',
      header: t('cycles.list.columns.period'),
      render: (c) => (
        <Text span size="sm" c="dimmed" style={{ fontVariantNumeric: 'tabular-nums' }}>
          {t('cycles.list.period', {
            start: formatDate(c.start_date),
            end: formatDate(c.end_date),
          })}
        </Text>
      ),
    },
    {
      key: 'status',
      header: t('cycles.list.columns.status'),
      render: (c) => <CycleBadge kind={cycleBadge(c, openCycle)} />,
    },
    {
      key: 'balance',
      header: t('cycles.list.columns.balance'),
      align: 'right',
      render: (c) => <CycleBalance cycleId={c.id} label={c.label} />,
    },
    {
      key: 'actions',
      header: t('cycles.list.columns.actions'),
      align: 'right',
      render: (c) => (
        <Group gap={4} justify="flex-end" wrap="nowrap">
          <Button
            component={Link}
            to={cyclePath(c.id)}
            variant="subtle"
            size="compact-sm"
            aria-label={t('cycles.list.openLabel', { label: c.label })}
          >
            {t('cycles.list.open')}
          </Button>
          <RowMenu
            cycle={c}
            kind={cycleBadge(c, openCycle)}
            canEdit={canEdit}
            onPrint={(cycle) => setPrinting({ cycle, opened: true })}
            onEdit={setEditing}
            onStatus={setStatusRequest}
            onDelete={setDeleting}
          />
        </Group>
      ),
    },
  ];

  let content;
  if (list.isLoadingError) {
    content = (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('cycles.list.loadError')} {errorMessage(list.error)}
        </Text>
        <Button variant="default" onClick={() => void list.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  } else if (!list.data) {
    content = (
      <Stack gap="xs" role="status" aria-label={t('app.loading')}>
        <Skeleton height={44} />
        <Skeleton height={44} />
        <Skeleton height={44} />
      </Stack>
    );
  } else {
    content = (
      <Stack gap="md">
        <DataTable
          label={t('cycles.list.tableLabel')}
          columns={columns}
          rows={cycles}
          rowKey={(c) => c.id}
          highlight={(c) => c.status === 'open'}
          empty={
            <EmptyState
              icon={<IconCalendarPlus size={30} stroke={1.5} />}
              title={t('cycles.list.empty.title')}
              description={t(canEdit ? 'cycles.list.empty.body' : 'cycles.list.empty.readOnly')}
              action={
                canEdit && (
                  <Group justify="center" gap="xs" mt="xs">
                    <Button component={Link} to="/bem-vindo">
                      {t('cycles.list.empty.guided')}
                    </Button>
                    <Button variant="default" onClick={openNew}>
                      {t('cycles.create.action')}
                    </Button>
                  </Group>
                )
              }
            />
          }
        />
        {list.hasNextPage && (
          <Center>
            <Button
              variant="default"
              loading={list.isFetchingNextPage}
              onClick={() => void list.fetchNextPage()}
            >
              {t('cycles.list.loadMore')}
            </Button>
          </Center>
        )}
      </Stack>
    );
  }

  return (
    <Stack gap="lg">
      <Group justify="space-between" align="flex-start" gap="md">
        <Stack gap={4}>
          <Title order={1}>{t('cycles.list.title')}</Title>
          <Text c="dimmed" maw="60ch">
            {t('cycles.list.description')}
          </Text>
        </Stack>
        {canEdit && (
          <Button leftSection={<IconPlus size={18} aria-hidden="true" />} onClick={openNew}>
            {t('cycles.create.action')}
          </Button>
        )}
      </Group>

      {outside && (
        <Alert
          color="yellow"
          variant="light"
          withCloseButton
          closeButtonLabel={t('actions.close')}
          onClose={() => setOutside(null)}
        >
          <Stack gap={4} align="flex-start">
            <Text size="sm">
              {outside.transactions_outside_range === 1
                ? t('cycles.list.outsideRange.one', { label: outside.label })
                : t('cycles.list.outsideRange.other', {
                    count: outside.transactions_outside_range,
                    label: outside.label,
                  })}
            </Text>
            <Anchor component={Link} to={`${cyclePath(outside.id)}/lancamentos`} size="sm">
              {t('cycles.list.outsideRange.link')}
            </Anchor>
          </Stack>
        </Alert>
      )}

      {content}

      <EditCycleDialog cycle={editing} onClose={() => setEditing(null)} onSaved={onSaved} />
      <CycleStatusDialog request={statusRequest} onClose={() => setStatusRequest(null)} />
      {printed && (
        <CyclePdfDialog
          opened={printing?.opened ?? false}
          cycle={printed}
          kind={cycleBadge(printed, openCycle)}
          onClose={() => setPrinting({ cycle: printed, opened: false })}
        />
      )}
      {deleting && <DeleteCycleDialog cycle={deleting} onClose={() => setDeleting(null)} />}
    </Stack>
  );
}

/** Menu da linha: o PDF, para todos; para `editor`, também Editar, a ação de status do selo e, no planejado, Excluir. */
function RowMenu({
  cycle,
  kind,
  canEdit,
  onPrint,
  onEdit,
  onStatus,
  onDelete,
}: {
  cycle: Cycle;
  kind: CycleBadgeKind;
  canEdit: boolean;
  onPrint: (cycle: Cycle) => void;
  onEdit: (cycle: Cycle) => void;
  onStatus: (request: CycleStatusRequest) => void;
  onDelete: (cycle: Cycle) => void;
}) {
  const status = STATUS_ACTION[kind];
  return (
    <Menu position="bottom-end" withinPortal>
      <Menu.Target>
        <ActionIcon
          variant="subtle"
          color="gray"
          aria-label={t('cycles.status.menu', { label: cycle.label })}
        >
          <IconDotsVertical size={18} aria-hidden="true" />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        {canEdit && (
          <>
            <Menu.Item
              leftSection={<IconPencil size={16} aria-hidden="true" />}
              onClick={() => onEdit(cycle)}
            >
              {t('cycles.list.edit')}
            </Menu.Item>
            <Menu.Item
              leftSection={<status.icon size={16} aria-hidden="true" />}
              onClick={() => onStatus({ action: status.action, cycle })}
            >
              {t(status.label)}
            </Menu.Item>
          </>
        )}
        <Menu.Item
          leftSection={<IconPrinter size={16} aria-hidden="true" />}
          onClick={() => onPrint(cycle)}
        >
          {t('cycles.pdf.action')}
        </Menu.Item>
        {canEdit && cycle.status === 'planned' && (
          <Menu.Item
            color="red"
            leftSection={<IconTrash size={16} aria-hidden="true" />}
            onClick={() => onDelete(cycle)}
          >
            {t('cycles.delete.action')}
          </Menu.Item>
        )}
      </Menu.Dropdown>
    </Menu>
  );
}
