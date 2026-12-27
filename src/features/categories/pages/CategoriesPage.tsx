import { Button, Skeleton, Stack, Text } from '@mantine/core';
import { IconTags } from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import { errorMessage } from '@/api/errors';
import { EmptyState } from '@/components/EmptyState';
import { RegistryPage } from '@/components/registry/RegistryPage';
import { SidePanelForm } from '@/components/registry/SidePanelForm';
import { toast } from '@/components/Toast';
import { useCan } from '@/features/auth/guards';
import { t } from '@/i18n/pt-BR';
import { normalizeSearch as foldText } from '@/lib/text';
import { CategoryForm, categoryErrors } from '../components/CategoryForm';
import { CategoryTree } from '../components/CategoryTree';
import { useArchiveCategory, useCategoryList, useUpdateCategory } from '../hooks/useCategories';
import type { Category } from '../types';

type Panel = { mode: 'new' } | { mode: 'edit'; category: Category } | null;

/** `/cadastros/categorias` (FE-021): os códigos de Tipo da planilha e suas cores. */
export function CategoriesPage() {
  const query = useCategoryList();
  const update = useUpdateCategory();
  const archive = useArchiveCategory();
  const canEdit = useCan('editor');

  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);

  const all = useMemo(() => query.data ?? [], [query.data]);
  const shown = useMemo(() => {
    const q = foldText(search.trim());
    return all
      .filter((c) => showArchived || c.archived_at === null)
      .filter((c) => !q || foldText(c.name).includes(q) || foldText(c.code ?? '').startsWith(q));
  }, [all, search, showArchived]);

  const onArchive = async (category: Category) => {
    try {
      await archive.mutateAsync(category.id);
      toast.success(t('registry.archivedToast', { name: category.name }));
    } catch (error) {
      toast.error(errorMessage(error, categoryErrors));
      throw error;
    }
  };

  const onRestore = async (category: Category) => {
    try {
      await update.mutateAsync({ id: category.id, body: { archived: false } });
      toast.success(t('registry.restored', { name: category.name }));
    } catch (error) {
      toast.error(errorMessage(error, categoryErrors));
      throw error;
    }
  };

  let content;
  if (query.isLoadingError) {
    content = (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('categories.loadError')} {errorMessage(query.error)}
        </Text>
        <Button variant="default" onClick={() => void query.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  } else if (!query.data) {
    content = (
      <Stack gap="sm" role="status" aria-label={t('app.loading')}>
        <Skeleton height={56} />
        <Skeleton height={56} />
        <Skeleton height={56} />
      </Stack>
    );
  } else if (all.length === 0) {
    content = (
      <EmptyState
        icon={<IconTags size={30} stroke={1.5} />}
        title={t('categories.empty.title')}
        description={t('categories.empty.body')}
        action={
          canEdit
            ? { label: t('categories.new'), onClick: () => setPanel({ mode: 'new' }) }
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
      <CategoryTree
        all={all}
        shown={shown}
        canEdit={canEdit}
        onEdit={(category) => setPanel({ mode: 'edit', category })}
        onArchive={onArchive}
        onRestore={onRestore}
      />
    );
  }

  return (
    <>
      <RegistryPage
        title={t('categories.title')}
        description={t('categories.description')}
        search={search}
        onSearch={setSearch}
        showArchived={showArchived}
        onShowArchived={setShowArchived}
        newLabel={t('categories.new')}
        onNew={() => setPanel({ mode: 'new' })}
      >
        {content}
      </RegistryPage>

      <SidePanelForm
        opened={panel !== null}
        onClose={() => setPanel(null)}
        title={
          panel?.mode === 'edit'
            ? t('categories.editTitle', { name: panel.category.name })
            : t('categories.newTitle')
        }
      >
        {panel && (
          <CategoryForm
            key={panel.mode === 'edit' ? panel.category.id : 'new'}
            category={panel.mode === 'edit' ? panel.category : null}
            all={all}
            onDone={() => setPanel(null)}
          />
        )}
      </SidePanelForm>
    </>
  );
}
