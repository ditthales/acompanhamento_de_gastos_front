import { ActionIcon, Group, Select, type ComboboxItem } from '@mantine/core';
import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import { useMemo } from 'react';
import { CycleBadge } from '@/components/CycleBadge';
import { useWorkspace } from '@/features/workspace/api';
import { t } from '@/i18n/pt-BR';
import { cycleBadge, type CycleBadgeKind } from '@/lib/dates';
import { useCycle, useRecentCycles } from './api';
import classes from './CycleSelector.module.css';
import type { Cycle } from './types';

interface Option extends ComboboxItem {
  badge: CycleBadgeKind;
}

/**
 * Seletor de ciclo do cabeçalho, como as abas da planilha: lista os 24 mais recentes com o selo
 * de cada um, e setas para o anterior e o próximo (`previous_id`/`next_id`), que alcançam também
 * os ciclos fora da lista.
 */
export function CycleSelector({
  selectedId,
  onSelect,
}: {
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const workspace = useWorkspace();
  const recent = useRecentCycles();
  const selected = useCycle(selectedId);
  const openId = workspace.data?.open_cycle_id ?? null;
  const items = recent.data;
  const openInList = items?.find((c) => c.status === 'open');
  // O ciclo atual fora dos 24 (raro) é buscado só para comparar o mês de referência.
  const openFallback = useCycle(items && !openInList ? openId : null);
  const openCycle = openInList ?? openFallback.data ?? null;

  const options = useMemo<Option[]>(() => {
    const list: Cycle[] = [...(items ?? [])];
    // Ciclo alcançado pelas setas, mais antigo que os 24: entra na lista para aparecer no campo.
    if (selected.data && !list.some((c) => c.id === selected.data.id)) list.push(selected.data);
    return list.map((c) => ({ value: c.id, label: c.label, badge: cycleBadge(c, openCycle) }));
  }, [items, selected.data, openCycle]);

  const current = options.find((o) => o.value === selectedId);
  const previousId = selected.data?.previous_id ?? null;
  const nextId = selected.data?.next_id ?? null;

  return (
    <Group wrap="nowrap" className={classes.selector}>
      <ActionIcon
        variant="subtle"
        size="lg"
        miw={0}
        w={{ base: 26, xs: 34 }}
        aria-label={t('cycles.selector.previous')}
        disabled={!previousId}
        onClick={() => previousId && onSelect(previousId)}
      >
        <IconChevronLeft size={20} aria-hidden="true" />
      </ActionIcon>
      <Select
        aria-label={t('cycles.selector.label')}
        placeholder={t('cycles.selector.empty')}
        data={options}
        value={selectedId}
        onChange={(id) => id && onSelect(id)}
        allowDeselect={false}
        checkIconPosition="right"
        maxDropdownHeight={320}
        w={{ base: 160, xs: 180 }}
        // Com 16px (touch.css), "dez-26-jan-27" só cabe em 360px com a seta mais perto da borda
        // e, no celular, as setas mais estreitas (a busca entrou no cabeçalho na FE-120).
        styles={{ input: { paddingInline: '10px 26px' } }}
        comboboxProps={{ width: 240, position: 'bottom-start' }}
        renderOption={({ option }) => (
          <Group justify="space-between" gap="xs" wrap="nowrap" style={{ flex: 1 }}>
            <span>{option.label}</span>
            <CycleBadge kind={(option as Option).badge} />
          </Group>
        )}
      />
      {current && (
        <Group visibleFrom="xs" gap={0}>
          <CycleBadge kind={current.badge} />
        </Group>
      )}
      <ActionIcon
        variant="subtle"
        size="lg"
        miw={0}
        w={{ base: 26, xs: 34 }}
        aria-label={t('cycles.selector.next')}
        disabled={!nextId}
        onClick={() => nextId && onSelect(nextId)}
      >
        <IconChevronRight size={20} aria-hidden="true" />
      </ActionIcon>
    </Group>
  );
}
