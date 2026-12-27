import { Button, Skeleton, Stack, Text } from '@mantine/core';
import { IconCreditCard } from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import { errorMessage, isApiError } from '@/api/errors';
import { EmptyState } from '@/components/EmptyState';
import { RegistryPage } from '@/components/registry/RegistryPage';
import { SidePanelForm } from '@/components/registry/SidePanelForm';
import { toast } from '@/components/Toast';
import { useCan } from '@/features/auth/guards';
import { useInstallmentPlans } from '@/features/installments/hooks/useInstallmentPlans';
import { t } from '@/i18n/pt-BR';
import { normalizeSearch as foldText } from '@/lib/text';
import { AccountForm } from '../components/AccountForm';
import { AccountList } from '../components/AccountList';
import { ArchiveBlockedDialog, type ArchiveBlockers } from '../components/ArchiveBlockedDialog';
import {
  useAccountList,
  useArchiveAccount,
  useReorderAccounts,
  useUpdateAccount,
} from '../hooks/useAccounts';
import { nextSortOrder, reorderAccounts } from '../order';
import type { Account } from '../types';

type Panel = { mode: 'new' } | { mode: 'edit'; account: Account; fillLoan?: boolean } | null;

const ids = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];

/** Bloqueios de arquivamento nos `details` de um `422 BUSINESS_RULE` (BE-034), ou `null`. */
function blockersOf(error: unknown, account: Account): ArchiveBlockers | null {
  if (!isApiError(error) || error.code !== 'BUSINESS_RULE') return null;
  const blockers: ArchiveBlockers = { accountName: account.name, planIds: [], recurringIds: [] };
  for (const d of error.details) {
    if (d.issue === 'account_has_active_installments') {
      blockers.planIds.push(...ids(d.installment_plan_ids));
    } else if (d.issue === 'account_has_active_recurring') {
      blockers.recurringIds.push(...ids(d.recurring_template_ids));
    }
  }
  return blockers.planIds.length || blockers.recurringIds.length ? blockers : null;
}

/** `/cadastros/contas` (FE-020): cartões, contas e credores, os blocos da planilha. */
export function AccountsPage() {
  const query = useAccountList();
  const plans = useInstallmentPlans({ state: 'all' }).data?.items;
  const update = useUpdateAccount();
  const archive = useArchiveAccount();
  const reorder = useReorderAccounts();
  const canEdit = useCan('editor');

  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [blockers, setBlockers] = useState<ArchiveBlockers | null>(null);

  const all = useMemo(() => query.data ?? [], [query.data]);
  const shown = useMemo(() => {
    const q = foldText(search.trim());
    return all
      .filter((a) => showArchived || a.archived_at === null)
      .filter(
        (a) => !q || foldText(a.name).includes(q) || foldText(a.institution ?? '').includes(q),
      );
  }, [all, search, showArchived]);

  const onArchive = async (account: Account) => {
    try {
      await archive.mutateAsync(account.id);
      toast.success(t('registry.archivedToast', { name: account.name }));
    } catch (error) {
      const found = blockersOf(error, account);
      if (found) setBlockers(found);
      else toast.error(errorMessage(error));
      throw error;
    }
  };

  const onRestore = async (account: Account) => {
    try {
      await update.mutateAsync({ id: account.id, body: { archived: false } });
      toast.success(t('registry.restored', { name: account.name }));
    } catch (error) {
      toast.error(errorMessage(error));
      throw error;
    }
  };

  const onMove = (activeId: string, overId: string) => {
    const changes = reorderAccounts(all, activeId, overId);
    if (changes.length === 0) return;
    reorder.mutate(changes, { onError: () => toast.error(t('accounts.order.error')) });
  };

  let content;
  if (query.isLoadingError) {
    content = (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('accounts.loadError')} {errorMessage(query.error)}
        </Text>
        <Button variant="default" onClick={() => void query.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  } else if (!query.data) {
    content = (
      <Stack gap="sm" role="status" aria-label={t('app.loading')}>
        <Skeleton height={20} width={160} />
        <Skeleton height={60} />
        <Skeleton height={60} />
        <Skeleton height={60} />
      </Stack>
    );
  } else if (all.length === 0) {
    content = (
      <EmptyState
        icon={<IconCreditCard size={30} stroke={1.5} />}
        title={t('accounts.empty.title')}
        description={t('accounts.empty.body')}
        action={
          canEdit
            ? { label: t('accounts.new'), onClick: () => setPanel({ mode: 'new' }) }
            : undefined
        }
      />
    );
  } else if (shown.length === 0) {
    content = (
      <Text c="dimmed" size="sm">
        {t('registry.noResults', { query: search.trim() })}
      </Text>
    );
  } else {
    content = (
      <Stack gap="xs">
        {search.trim() !== '' && canEdit && (
          <Text size="xs" c="dimmed">
            {t('accounts.order.searching')}
          </Text>
        )}
        <AccountList
          accounts={shown}
          plans={plans}
          canEdit={canEdit}
          sortable={search.trim() === ''}
          onEdit={(account) => setPanel({ mode: 'edit', account })}
          onFillLoan={(account) => setPanel({ mode: 'edit', account, fillLoan: true })}
          onArchive={onArchive}
          onRestore={onRestore}
          onMove={onMove}
        />
      </Stack>
    );
  }

  return (
    <>
      <RegistryPage
        title={t('accounts.title')}
        description={t('accounts.description')}
        search={search}
        onSearch={setSearch}
        showArchived={showArchived}
        onShowArchived={setShowArchived}
        newLabel={t('accounts.new')}
        onNew={() => setPanel({ mode: 'new' })}
      >
        {content}
      </RegistryPage>

      <SidePanelForm
        opened={panel !== null}
        onClose={() => setPanel(null)}
        title={
          panel?.mode === 'edit'
            ? t('accounts.editTitle', { name: panel.account.name })
            : t('accounts.newTitle')
        }
      >
        {panel && (
          <AccountForm
            key={panel.mode === 'edit' ? panel.account.id : 'new'}
            account={panel.mode === 'edit' ? panel.account : null}
            fillLoan={panel.mode === 'new' || panel.fillLoan === true}
            sortOrder={nextSortOrder(all)}
            onDone={() => setPanel(null)}
          />
        )}
      </SidePanelForm>

      <ArchiveBlockedDialog blockers={blockers} onClose={() => setBlockers(null)} />
    </>
  );
}
