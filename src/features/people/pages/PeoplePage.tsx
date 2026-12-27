import { Button, Skeleton, Stack, Text } from '@mantine/core';
import { IconUsers } from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import { errorMessage, isApiError } from '@/api/errors';
import { EmptyState } from '@/components/EmptyState';
import { RegistryPage } from '@/components/registry/RegistryPage';
import { SidePanelForm } from '@/components/registry/SidePanelForm';
import { toast } from '@/components/Toast';
import { useCan } from '@/features/auth/guards';
import { t } from '@/i18n/pt-BR';
import { normalizeSearch as foldText } from '@/lib/text';
import { ArchivePersonBlocked, ArchivePersonConfirm } from '../components/ArchivePersonDialogs';
import { PersonForm, personErrors } from '../components/PersonForm';
import { PersonList } from '../components/PersonList';
import {
  useArchivePerson,
  usePeopleList,
  usePreviewArchivePerson,
  useUpdatePerson,
  type ArchivePersonPreview,
} from '../hooks/usePeople';
import type { Person } from '../types';

type Panel = { mode: 'new' } | { mode: 'edit'; person: Person } | null;

const ids = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];

/** Regras do `422 used_in_split_rule` do `DELETE` real (BE-026), ou `null`. */
function ruleIdsOf(error: unknown): string[] | null {
  if (!isApiError(error) || error.code !== 'BUSINESS_RULE') return null;
  const detail = error.details.find((d) => d.issue === 'used_in_split_rule');
  return detail ? ids(detail.split_rule_ids) : null;
}

/**
 * `/pessoas` (FE-022): com quem o dinheiro é dividido ou trocado, e quanto cada um deve no total
 * (`balance_cents` da própria lista, BE-023). "Você" vem primeiro e não se arquiva.
 */
export function PeoplePage() {
  const query = usePeopleList();
  const update = useUpdatePerson();
  const preview = usePreviewArchivePerson();
  const archive = useArchivePerson();
  const canEdit = useCan('editor');

  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ person: Person; preview: ArchivePersonPreview } | null>(
    null,
  );
  const [blocked, setBlocked] = useState<{ person: Person; ruleIds: string[] } | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [restoreErrors, setRestoreErrors] = useState<Record<string, string>>({});

  const all = useMemo(() => query.data ?? [], [query.data]);
  const others = all.filter((p) => !p.is_self);
  const shown = useMemo(() => {
    const q = foldText(search.trim());
    return all
      .filter((p) => showArchived || p.archived_at === null)
      .filter((p) => !q || foldText(p.name).includes(q) || foldText(p.notes ?? '').includes(q));
  }, [all, search, showArchived]);

  /** Primeiro o `dry_run`: com regras ativas bloqueia; senão confirma (com o saldo, se houver). */
  const onArchive = async (person: Person) => {
    setCheckingId(person.id);
    try {
      const result = await preview.mutateAsync(person.id);
      if (result.split_rules.length > 0) setBlocked({ person, ruleIds: result.split_rules });
      else setConfirm({ person, preview: result });
    } catch (error) {
      toast.error(errorMessage(error, personErrors));
    } finally {
      setCheckingId(null);
    }
  };

  const onConfirmArchive = async () => {
    if (!confirm) return;
    const { person } = confirm;
    try {
      await archive.mutateAsync(person.id);
      toast.success(t('registry.archivedToast', { name: person.name }));
    } catch (error) {
      // Uma regra pode ter ficado ativa entre o `dry_run` e o arquivamento.
      const ruleIds = ruleIdsOf(error);
      if (ruleIds) setBlocked({ person, ruleIds });
      else toast.error(errorMessage(error, personErrors));
    } finally {
      setConfirm(null);
    }
  };

  const onRestore = async (person: Person) => {
    setRestoringId(person.id);
    setRestoreErrors((current) => {
      const next = { ...current };
      delete next[person.id];
      return next;
    });
    try {
      await update.mutateAsync({ id: person.id, body: { archived: false } });
      toast.success(t('registry.restored', { name: person.name }));
    } catch (error) {
      const message =
        isApiError(error) && error.code === 'DUPLICATE_NAME'
          ? t('people.errors.restoreDuplicate', { name: person.name })
          : errorMessage(error, personErrors);
      setRestoreErrors((current) => ({ ...current, [person.id]: message }));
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
          {t('people.loadError')} {errorMessage(query.error)}
        </Text>
        <Button variant="default" onClick={() => void query.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  } else if (!query.data) {
    content = (
      <Stack gap="sm" role="status" aria-label={t('app.loading')}>
        <Skeleton height={68} />
        <Skeleton height={68} />
        <Skeleton height={68} />
      </Stack>
    );
  } else if (shown.length === 0) {
    content = (
      <Text c="dimmed" size="sm">
        {t('registry.noResults', { query: search.trim() })}
      </Text>
    );
  } else {
    content = (
      <Stack gap="lg">
        <PersonList
          people={shown}
          canEdit={canEdit}
          checkingId={checkingId}
          restoringId={restoringId}
          restoreErrors={restoreErrors}
          onEdit={(person) => setPanel({ mode: 'edit', person })}
          onArchive={(person) => void onArchive(person)}
          onRestore={(person) => void onRestore(person)}
        />
        {others.length === 0 && search.trim() === '' && (
          <EmptyState
            icon={<IconUsers size={30} stroke={1.5} />}
            title={t('people.empty.title')}
            description={t('people.empty.body')}
            action={canEdit ? { label: t('people.new'), onClick: openNew } : undefined}
          />
        )}
      </Stack>
    );
  }

  return (
    <>
      <RegistryPage
        title={t('people.title')}
        description={t('people.description')}
        search={search}
        onSearch={setSearch}
        showArchived={showArchived}
        onShowArchived={setShowArchived}
        newLabel={t('people.new')}
        onNew={openNew}
      >
        {content}
      </RegistryPage>

      <SidePanelForm
        opened={panel !== null}
        onClose={() => setPanel(null)}
        title={
          panel?.mode === 'edit'
            ? t('people.editTitle', { name: panel.person.name })
            : t('people.newTitle')
        }
      >
        {panel && (
          <PersonForm
            key={panel.mode === 'edit' ? panel.person.id : 'new'}
            person={panel.mode === 'edit' ? panel.person : null}
            onDone={() => setPanel(null)}
          />
        )}
      </SidePanelForm>

      <ArchivePersonConfirm
        target={confirm}
        loading={archive.isPending}
        onConfirm={() => void onConfirmArchive()}
        onCancel={() => setConfirm(null)}
      />
      <ArchivePersonBlocked blocked={blocked} onClose={() => setBlocked(null)} />
    </>
  );
}
