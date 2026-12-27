import {
  Combobox,
  Group,
  InputBase,
  Loader,
  Text,
  useCombobox,
  type InputBaseProps,
} from '@mantine/core';
import { useMemo, useState, type KeyboardEvent } from 'react';
import { useCategories } from '@/features/categories/api';
import { categoryTree, inScope, type CategoryNode } from '@/features/categories/tree';
import type { Category } from '@/features/categories/types';
import { t } from '@/i18n/pt-BR';
import { colorOrNeutral } from '@/lib/color';
import { normalizeSearch } from '@/lib/text';
import { CategoryChip } from './CategoryChip';

export interface CategoryPickerProps extends Omit<
  InputBaseProps,
  'value' | 'onChange' | 'leftSection' | 'rightSection'
> {
  value: string | null;
  onChange: (id: string | null, category: Category | null) => void;
  /** `expense` ou `income` (as `both` entram sempre). Sem escopo, mostra todas. */
  scope?: 'expense' | 'income';
  onBlur?: () => void;
  name?: string;
  placeholder?: string;
  disabled?: boolean;
}

function matches(node: CategoryNode, query: string): boolean {
  if (query === '') return true;
  return (
    normalizeSearch(node.code ?? '').startsWith(query) ||
    normalizeSearch(node.name).includes(query) ||
    normalizeSearch(node.path).includes(query)
  );
}

/**
 * Seletor de categoria pelo jeito da planilha: digitar o código exato (`CF`) e Enter seleciona na
 * hora, sem precisar escolher na lista. Também busca por nome, sem diferenciar acentos, e mostra a
 * árvore `pai › filha` com o chip colorido. Lê `GET {ws}/categories` (BE-035) e filtra por `scope`.
 */
export function CategoryPicker({
  value,
  onChange,
  scope,
  onBlur,
  label = t('components.categoryPicker.label'),
  placeholder = t('components.categoryPicker.placeholder'),
  error,
  ...props
}: CategoryPickerProps) {
  const query = useCategories();
  const nodes = useMemo(() => {
    const all = (query.data ?? []).filter((c) => c.archived_at === null);
    return categoryTree(
      all,
      all.filter((c) => inScope(c, scope)),
    );
  }, [query.data, scope]);
  const selected = nodes.find((n) => n.id === value) ?? null;

  const combobox = useCombobox({ onDropdownClose: () => combobox.resetSelectedOption() });
  // `null`: o campo mostra a categoria escolhida; texto: o usuário está buscando.
  const [search, setSearch] = useState<string | null>(null);
  const shown = search ?? selected?.path ?? '';
  const needle = normalizeSearch(search ?? '');
  const filtered = nodes.filter((n) => matches(n, needle));

  const choose = (node: CategoryNode | null) => {
    setSearch(null);
    combobox.closeDropdown();
    onChange(node?.id ?? null, node);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter' || search === null) return;
    const exact = nodes.find((n) => n.code !== null && normalizeSearch(n.code) === needle);
    if (exact) {
      // Código exato vence a opção destacada: seleciona e fecha, como digitar `CF` na planilha.
      event.preventDefault();
      event.stopPropagation();
      choose(exact);
    }
  };

  return (
    <Combobox store={combobox} onOptionSubmit={(id) => choose(nodes.find((n) => n.id === id)!)}>
      <Combobox.Target>
        <InputBase
          {...props}
          label={label}
          placeholder={placeholder}
          value={shown}
          error={error ?? (query.isLoadingError ? t('components.loadError') : undefined)}
          autoComplete="off"
          leftSection={
            selected && search === null ? (
              <span
                aria-hidden="true"
                style={{
                  width: 12,
                  height: 12,
                  borderRadius: '50%',
                  background: colorOrNeutral(selected.color),
                }}
              />
            ) : null
          }
          rightSection={query.isPending ? <Loader size={14} /> : <Combobox.Chevron />}
          rightSectionPointerEvents="none"
          onChange={(event) => {
            setSearch(event.currentTarget.value);
            combobox.openDropdown();
            combobox.updateSelectedOptionIndex();
          }}
          onClick={() => combobox.openDropdown()}
          onKeyDownCapture={handleKeyDown}
          onBlur={() => {
            combobox.closeDropdown();
            // Texto apagado limpa a escolha; texto solto volta para a categoria escolhida.
            if (search !== null && search.trim() === '' && value !== null) onChange(null, null);
            setSearch(null);
            onBlur?.();
          }}
        />
      </Combobox.Target>

      <Combobox.Dropdown>
        <Combobox.Options
          mah={280}
          style={{ overflowY: 'auto' }}
          aria-label={typeof label === 'string' ? label : undefined}
        >
          {filtered.length === 0 ? (
            <Combobox.Empty>{t('components.categoryPicker.empty')}</Combobox.Empty>
          ) : (
            filtered.map((node) => (
              <Combobox.Option
                key={node.id}
                value={node.id}
                active={node.id === value}
                aria-label={node.code ? `${node.code} ${node.path}` : node.path}
              >
                <Group gap="xs" wrap="nowrap" pl={node.depth * 16}>
                  <CategoryChip category={node} codeOnly />
                  <Text size="sm" truncate>
                    {node.path}
                  </Text>
                </Group>
              </Combobox.Option>
            ))
          )}
        </Combobox.Options>
      </Combobox.Dropdown>
    </Combobox>
  );
}
