import { Button, Skeleton, Stack, Text } from '@mantine/core';
import { IconRepeat } from '@tabler/icons-react';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { errorMessage } from '@/api/errors';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmptyState } from '@/components/EmptyState';
import { RegistryPage } from '@/components/registry/RegistryPage';
import { SidePanelForm } from '@/components/registry/SidePanelForm';
import { toast } from '@/components/Toast';
import { useAccounts } from '@/features/accounts/api';
import { useCan } from '@/features/auth/guards';
import { useToday } from '@/features/auth/hooks/useToday';
import { useCategories } from '@/features/categories/api';
import { usePeople } from '@/features/people/api';
import { useSplitRuleList } from '@/features/split-rules/hooks/useSplitRules';
import { t } from '@/i18n/pt-BR';
import { normalizeSearch } from '@/lib/text';
import { RecurringForm, recurringErrors } from '../components/RecurringForm';
import { RecurringSection, type RecurringLookups } from '../components/RecurringList';
import { useArchiveRecurring, useRecurringList, useUpdateRecurring } from '../hooks/useRecurring';
import { useRenewals } from '../hooks/useRenewals';
import type { RecurringTemplate } from '../types';

type Panel = { mode: 'new' } | { mode: 'edit'; template: RecurringTemplate } | null;

const byId = <T extends { id: string }>(items: T[] | undefined) =>
  new Map((items ?? []).map((item) => [item.id, item]));

/**
 * `/cadastros/recorrentes` (FE-024): o que se repete, em duas seções (Receitas e
 * Despesas) com a soma mensal de cada. A ordem é a da API (BE-090): receitas primeiro, depois
 * pelo dia. `?editar=<id>` abre o item no formulário e destaca a linha (o link do checklist, FE-169).
 */
export function RecurringPage() {
  const query = useRecurringList();
  const archive = useArchiveRecurring();
  const update = useUpdateRecurring();
  const canEdit = useCan('editor');
  const [params, setParams] = useSearchParams();
  const currentMonth = `${useToday().slice(0, 7)}-01`;

  const accounts = useAccounts().data;
  const categories = useCategories().data;
  const people = usePeople().data;
  const rules = useSplitRuleList().data;
  const renewals = useRenewals();
  const renewsIn = new Map(renewals.map((r) => [r.template_id, r.days]));
  const lookups = useMemo<RecurringLookups>(
    () => ({
      accounts: byId(accounts),
      categories: byId(categories),
      people: byId(people),
      rules: byId(rules),
    }),
    [accounts, categories, people, rules],
  );

  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [confirm, setConfirm] = useState<RecurringTemplate | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const shown = useMemo(() => {
    const q = normalizeSearch(search.trim());
    return (query.data?.items ?? [])
      .filter((r) => showArchived || r.archived_at === null)
      .filter((r) => !q || normalizeSearch(r.description).includes(q));
  }, [query.data, search, showArchived]);

  // `?editar=<id>`: abre o item assim que a lista chega; depois tira o parâmetro da URL.
  const editId = params.get('editar');
  const [openedFromUrl, setOpenedFromUrl] = useState<string | null>(null);
  if (editId && query.data && openedFromUrl !== editId) {
    setOpenedFromUrl(editId);
    const template = query.data.items.find((r) => r.id === editId);
    // Arquivado não se edita: aparece na lista, com o botão de restaurar.
    if (template && template.archived_at !== null) setShowArchived(true);
    else if (template && canEdit) setPanel({ mode: 'edit', template });
  }
  useEffect(() => {
    if (!editId || openedFromUrl !== editId) return;
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('editar');
        return next;
      },
      { replace: true },
    );
  }, [editId, openedFromUrl, setParams]);

  const onConfirmArchive = async () => {
    if (!confirm) return;
    try {
      await archive.mutateAsync(confirm.id);
      toast.success(t('recurring.archived', { name: confirm.description }));
    } catch (error) {
      toast.error(errorMessage(error, recurringErrors));
    } finally {
      setConfirm(null);
    }
  };

  const onRestore = async (template: RecurringTemplate) => {
    setRestoringId(template.id);
    try {
      await update.mutateAsync({ id: template.id, body: { archived: false } });
      toast.success(t('registry.restored', { name: template.description }));
    } catch (error) {
      toast.error(errorMessage(error, recurringErrors));
    } finally {
      setRestoringId(null);
    }
  };

  const openNew = () => setPanel({ mode: 'new' });

  let content;
  if (query.isLoadingError) {
    content = (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('recurring.loadError')} {errorMessage(query.error)}
        </Text>
        <Button variant="default" onClick={() => void query.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  } else if (!query.data) {
    content = (
      <Stack gap="sm" role="status" aria-label={t('app.loading')}>
        <Skeleton height={64} />
        <Skeleton height={64} />
        <Skeleton height={64} />
      </Stack>
    );
  } else if (query.data.items.length === 0) {
    content = (
      <EmptyState
        icon={<IconRepeat size={30} stroke={1.5} />}
        title={t('recurring.empty.title')}
        description={t('recurring.empty.body')}
        action={canEdit ? { label: t('recurring.new'), onClick: openNew } : undefined}
      />
    );
  } else if (shown.length === 0) {
    content = (
      <Text c="dimmed" size="sm">
        {t('registry.noResults', { query: search.trim() })}
      </Text>
    );
  } else {
    const { totals } = query.data;
    content = (
      <Stack gap="xl">
        {(['income', 'expense'] as const).map((type) => (
          <RecurringSection
            key={type}
            type={type}
            items={shown.filter((r) => r.type === type)}
            totalCents={type === 'income' ? totals.income_cents : totals.expense_cents}
            nonMonthlyCents={
              type === 'income' ? totals.non_monthly_income_cents : totals.non_monthly_expense_cents
            }
            currentMonth={currentMonth}
            lookups={lookups}
            renewsIn={renewsIn}
            canEdit={canEdit}
            busyId={restoringId}
            highlightedId={openedFromUrl}
            onEdit={(template) => setPanel({ mode: 'edit', template })}
            onArchive={setConfirm}
            onRestore={(template) => void onRestore(template)}
          />
        ))}
      </Stack>
    );
  }

  return (
    <>
      <RegistryPage
        title={t('recurring.title')}
        description={t('recurring.description')}
        search={search}
        onSearch={setSearch}
        showArchived={showArchived}
        onShowArchived={setShowArchived}
        newLabel={t('recurring.new')}
        onNew={openNew}
      >
        {content}
      </RegistryPage>

      <SidePanelForm
        // Espera o parâmetro sair da URL: no celular, o painel guarda o endereço para o voltar.
        opened={panel !== null && !editId}
        onClose={() => setPanel(null)}
        title={
          panel?.mode === 'edit'
            ? t('recurring.editTitle', { name: panel.template.description })
            : t('recurring.newTitle')
        }
      >
        {panel && (
          <RecurringForm
            key={panel.mode === 'edit' ? panel.template.id : 'new'}
            template={panel.mode === 'edit' ? panel.template : null}
            currentMonth={currentMonth}
            onDone={() => setPanel(null)}
          />
        )}
      </SidePanelForm>

      <ConfirmDialog
        opened={confirm !== null}
        title={t('recurring.archiveTitle', { name: confirm?.description ?? '' })}
        message={t('recurring.archiveBody')}
        confirmLabel={t('registry.archive')}
        loading={archive.isPending}
        onConfirm={() => void onConfirmArchive()}
        onCancel={() => setConfirm(null)}
      />
    </>
  );
}
