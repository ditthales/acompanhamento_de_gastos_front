import { ActionIcon, Badge, Group, Text, Tooltip } from '@mantine/core';
import { IconPencil } from '@tabler/icons-react';
import type { CSSProperties } from 'react';
import { ArchiveAction } from '@/components/registry/ArchiveAction';
import { t } from '@/i18n/pt-BR';
import { colorOrNeutral, readableTextColor } from '@/lib/color';
import { categoryTree, type CategoryNode } from '../tree';
import type { Category } from '../types';
import classes from './CategoryTree.module.css';

export interface CategoryTreeProps {
  /** Todas as categorias do workspace (para contar filhas e achar o pai). */
  all: Category[];
  /** As que aparecem (já filtradas pela busca e pelo "Mostrar arquivados"). */
  shown: Category[];
  canEdit: boolean;
  onEdit: (category: Category) => void;
  onArchive: (category: Category) => Promise<unknown>;
  onRestore: (category: Category) => Promise<unknown>;
}

type Branch = { node: CategoryNode; children: CategoryNode[] };

/** Agrupa a lista em ordem de árvore (`categoryTree`) em pais com as filhas. */
function branches(all: Category[], shown: Category[]): Branch[] {
  const out: Branch[] = [];
  for (const node of categoryTree(all, shown)) {
    if (node.depth === 1 && out.length > 0) out[out.length - 1]!.children.push(node);
    else out.push({ node, children: [] });
  }
  return out;
}

/** Filhas ativas de uma categoria: vão junto quando ela é arquivada (BE-038). */
export const activeChildren = (all: Category[], id: string) =>
  all.filter((c) => c.parent_id === id && c.archived_at === null);

/**
 * Árvore de categorias (FE-021): cada categoria principal com as subcategorias embaixo, presas a
 * um trilho na cor do pai. O código fica numa célula na cor da categoria, como a coluna Tipo da
 * planilha com a formatação condicional.
 */
export function CategoryTree({ all, shown, ...rowProps }: CategoryTreeProps) {
  return (
    <ul className={classes.tree} aria-label={t('categories.title')}>
      {branches(all, shown).map(({ node, children }) => (
        <li
          key={node.id}
          className={classes.branch}
          style={{ '--parent-color': colorOrNeutral(node.color) } as CSSProperties}
        >
          <CategoryRow
            category={node}
            path={node.parent_id ? node.path : null}
            all={all}
            {...rowProps}
          />
          {children.length > 0 && (
            <ul
              className={classes.children}
              aria-label={t('categories.subcategoriesOf', { name: node.name })}
            >
              {children.map((child) => (
                <li key={child.id}>
                  <CategoryRow category={child} path={null} all={all} child {...rowProps} />
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}

interface RowProps {
  category: Category;
  /** Caminho `Pai › Filha`, quando a filha aparece sem o pai (busca). */
  path: string | null;
  all: Category[];
  child?: boolean;
  canEdit: boolean;
  onEdit: (category: Category) => void;
  onArchive: (category: Category) => Promise<unknown>;
  onRestore: (category: Category) => Promise<unknown>;
}

function CategoryRow({
  category,
  path,
  all,
  child = false,
  canEdit,
  onEdit,
  onArchive,
  onRestore,
}: RowProps) {
  const archived = category.archived_at !== null;
  const color = colorOrNeutral(category.color);
  const kids = child ? [] : activeChildren(all, category.id);
  const kidCount = child ? 0 : all.filter((c) => c.parent_id === category.id).length;

  let archiveMessage: string | undefined;
  if (kids.length > 0) {
    const names = kids.map((k) => k.name).join(', ');
    archiveMessage =
      kids.length === 1
        ? t('categories.archiveWithChildrenOne', { names })
        : t('categories.archiveWithChildrenMany', { count: kids.length, names });
  }

  return (
    <div
      className={classes.row}
      data-child={child || undefined}
      data-archived={archived || undefined}
    >
      <span
        className={classes.code}
        style={{ backgroundColor: color, color: readableTextColor(color) }}
        aria-hidden={category.code ? undefined : true}
      >
        {category.code ?? ''}
      </span>
      <div className={classes.body}>
        <Group gap={8} wrap="nowrap">
          <Text fw={child ? 500 : 600} truncate>
            {category.name}
          </Text>
          {archived && (
            <Badge size="sm" variant="light" color="gray" radius="sm" tt="none">
              {t('registry.archived')}
            </Badge>
          )}
        </Group>
        {(path || kidCount > 0) && (
          <Text size="xs" c="dimmed" truncate>
            {path ??
              (kidCount === 1
                ? t('categories.childrenOne')
                : t('categories.childrenMany', { count: kidCount }))}
          </Text>
        )}
      </div>
      <Text size="sm" c="dimmed" className={classes.scope} data-scope={category.scope}>
        {t(`categories.scopeShort.${category.scope}`)}
      </Text>
      {canEdit && (
        <Group gap={2} wrap="nowrap" className={classes.actions}>
          {!archived && (
            <Tooltip label={t('registry.edit', { name: category.name })}>
              <ActionIcon
                variant="subtle"
                color="gray"
                aria-label={t('registry.edit', { name: category.name })}
                onClick={() => onEdit(category)}
              >
                <IconPencil size={18} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
          )}
          <ArchiveAction
            name={category.name}
            archived={archived}
            message={archiveMessage}
            onArchive={() => onArchive(category)}
            onRestore={() => onRestore(category)}
          />
        </Group>
      )}
    </div>
  );
}
