import { Button, Skeleton, Stack, Text } from '@mantine/core';
import { IconArrowsSplit2 } from '@tabler/icons-react';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { errorMessage, isApiError } from '@/api/errors';
import { EmptyState } from '@/components/EmptyState';
import { RegistryPage } from '@/components/registry/RegistryPage';
import { SidePanelForm } from '@/components/registry/SidePanelForm';
import { toast } from '@/components/Toast';
import { useCan } from '@/features/auth/guards';
import { t } from '@/i18n/pt-BR';
import { normalizeSearch as foldText } from '@/lib/text';
import { RuleBlockedDialog, type RuleBlockers } from '../components/RuleBlockedDialog';
import { RuleList } from '../components/RuleList';
import { SplitRuleForm, splitRuleErrors } from '../components/SplitRuleForm';
import { useArchiveSplitRule, useSplitRuleList, useUpdateSplitRule } from '../hooks/useSplitRules';
import type { SplitRule } from '../types';

type Panel = { mode: 'new' } | { mode: 'edit'; rule: SplitRule } | null;

const ids = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];

/** O que impede arquivar, nos `details` do `422 rule_in_use` (BE-044), ou `null`. */
function blockersOf(error: unknown, rule: SplitRule): RuleBlockers | null {
  if (!isApiError(error) || error.code !== 'BUSINESS_RULE') return null;
  const detail = error.details.find((d) => d.issue === 'rule_in_use');
  if (!detail) return null;
  return {
    ruleName: rule.name,
    planIds: ids(detail.installment_plan_ids),
    recurringIds: ids(detail.recurring_template_ids),
  };
}

/**
 * `/cadastros/divisao` (FE-023): as regras que dizem como dividir um gasto. `?editar=<id>` abre a
 * regra no formulário (é para onde o bloqueio de arquivar pessoa, FE-022, aponta).
 */
export function SplitRulesPage() {
  const query = useSplitRuleList();
  const update = useUpdateSplitRule();
  const archive = useArchiveSplitRule();
  const canEdit = useCan('editor');
  const [params, setParams] = useSearchParams();

  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [blockers, setBlockers] = useState<RuleBlockers | null>(null);

  const all = useMemo(() => query.data ?? [], [query.data]);
  const shown = useMemo(() => {
    const q = foldText(search.trim());
    return all
      .filter((r) => showArchived || r.archived_at === null)
      .filter(
        (r) =>
          !q ||
          foldText(r.name).includes(q) ||
          r.participants.some((p) => foldText(p.person_name).includes(q)),
      );
  }, [all, search, showArchived]);

  // `?editar=<id>`: abre a regra (ativa) assim que a lista chega; depois tira o parâmetro da URL.
  const editId = params.get('editar');
  const [openedFromUrl, setOpenedFromUrl] = useState<string | null>(null);
  if (editId && query.data && openedFromUrl !== editId) {
    setOpenedFromUrl(editId);
    const rule = query.data.find((r) => r.id === editId && r.archived_at === null);
    if (rule && canEdit) setPanel({ mode: 'edit', rule });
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

  const onArchive = async (rule: SplitRule) => {
    try {
      await archive.mutateAsync(rule.id);
      toast.success(t('registry.archivedToast', { name: rule.name }));
    } catch (error) {
      const found = blockersOf(error, rule);
      if (found) setBlockers(found);
      else toast.error(errorMessage(error, splitRuleErrors));
      throw error;
    }
  };

  const onRestore = async (rule: SplitRule) => {
    try {
      await update.mutateAsync({ id: rule.id, body: { archived: false } });
      toast.success(t('registry.restored', { name: rule.name }));
    } catch (error) {
      toast.error(errorMessage(error, splitRuleErrors));
      throw error;
    }
  };

  const openNew = () => setPanel({ mode: 'new' });

  let content;
  if (query.isLoadingError) {
    content = (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('splitRules.loadError')} {errorMessage(query.error)}
        </Text>
        <Button variant="default" onClick={() => void query.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  } else if (!query.data) {
    content = (
      <Stack gap="sm" role="status" aria-label={t('app.loading')}>
        <Skeleton height={84} />
        <Skeleton height={84} />
      </Stack>
    );
  } else if (all.length === 0) {
    content = (
      <EmptyState
        icon={<IconArrowsSplit2 size={30} stroke={1.5} />}
        title={t('splitRules.empty.title')}
        description={t('splitRules.empty.body')}
        action={canEdit ? { label: t('splitRules.new'), onClick: openNew } : undefined}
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
      <RuleList
        rules={shown}
        canEdit={canEdit}
        onEdit={(rule) => setPanel({ mode: 'edit', rule })}
        onArchive={onArchive}
        onRestore={onRestore}
      />
    );
  }

  return (
    <>
      <RegistryPage
        title={t('splitRules.title')}
        description={t('splitRules.description')}
        search={search}
        onSearch={setSearch}
        showArchived={showArchived}
        onShowArchived={setShowArchived}
        newLabel={t('splitRules.new')}
        onNew={openNew}
      >
        {content}
      </RegistryPage>

      <SidePanelForm
        opened={panel !== null}
        onClose={() => setPanel(null)}
        title={
          panel?.mode === 'edit'
            ? t('splitRules.editTitle', { name: panel.rule.name })
            : t('splitRules.newTitle')
        }
      >
        {panel && (
          <SplitRuleForm
            key={panel.mode === 'edit' ? panel.rule.id : 'new'}
            rule={panel.mode === 'edit' ? panel.rule : null}
            onDone={() => setPanel(null)}
          />
        )}
      </SidePanelForm>

      <RuleBlockedDialog blockers={blockers} onClose={() => setBlockers(null)} />
    </>
  );
}
