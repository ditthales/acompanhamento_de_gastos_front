import { Button, Menu, SegmentedControl, Select, Stack, Text } from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { IconChevronDown } from '@tabler/icons-react';
import { useId, useRef } from 'react';
import { errorMessage } from '@/api/errors';
import { toast } from '@/components/Toast';
import { usePeople } from '@/features/people/api';
import { t } from '@/i18n/pt-BR';
import { useCreateSplitRule, useSplitPreview, useSplitRuleList } from '../hooks/useSplitRules';
import {
  isAllOf,
  localParts,
  newRow,
  splitError,
  type SplitMode,
  type SplitState,
} from '../lib/split-editor';
import { ManualSharesField } from './ManualSharesField';
import classes from './SplitEditor.module.css';
import { SplitPreviewLine } from './SplitPreviewLine';

export interface SplitEditorProps {
  /** Valor do lançamento em centavos (`null` enquanto vazio). */
  amountCents: number | null;
  value: SplitState;
  onChange: (value: SplitState) => void;
  /** `false` na compra parcelada: só regra, e "Tudo de…" cria ou escolhe a regra "100% pessoa". */
  allowManual?: boolean;
}

/**
 * Editor de divisão (FE-052): de quem é cada parte de um gasto. "Só meu", "Usar regra" (com a
 * prévia do servidor, `GET …/preview`, 300 ms depois do último valor) ou "Manual" (pessoas e
 * valores ou %, "eu" com o resto). A pré-visualização fica sempre à vista e a soma bate com o
 * valor. O corpo do lançamento sai de `toSplitBody`; a validação, de `splitError`.
 */
export function SplitEditor({
  amountCents,
  value,
  onChange,
  allowManual = true,
}: SplitEditorProps) {
  const labelId = useId();
  const amount = amountCents ?? 0;
  const rules = useSplitRuleList().data ?? [];
  const people = usePeople().data ?? [];
  const self = people.find((p) => p.is_self);
  const others = people.filter((p) => !p.is_self && p.archived_at === null);
  const rule = rules.find((r) => r.id === value.ruleId) ?? null;

  const [debounced] = useDebouncedValue(amount, 300);
  const preview = useSplitPreview(
    value.mode === 'rule' ? value.ruleId : null,
    debounced,
    value.mode === 'rule' && debounced === amount && amount !== 0,
  );
  const server =
    value.mode === 'rule' && preview.data?.amount_cents === amount ? preview.data : null;
  const parts = server ? server.shares : localParts(value, amount, rule, t('people.you'));

  const set = (patch: Partial<SplitState>) => onChange({ ...value, ...patch, touched: true });
  const error = splitError(value, amountCents);

  // "Tudo de [pessoa]" na compra parcelada: reaproveita ou cria a regra, uma vez só.
  const createRule = useCreateSplitRule();
  const creating = useRef(false);
  const allOfRule = async (person: { id: string; name: string }) => {
    const existing = rules.find((r) => isAllOf(r, person.id));
    if (existing) return set({ mode: 'rule', ruleId: existing.id });
    if (creating.current) return;
    creating.current = true;
    try {
      const created = await createRule.mutateAsync({
        name: t('splitRules.editor.allOfRuleName', { name: person.name }),
        method: 'percent',
        participants: [{ person_id: person.id, percent: 100 }],
      });
      set({ mode: 'rule', ruleId: created.id });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      creating.current = false;
    }
  };
  const allOfManual = (person: { id: string; name: string }) =>
    set({
      mode: 'manual',
      rows: [{ ...newRow(person), amount_cents: Math.abs(amount) }],
    });

  const modes = [
    { value: 'mine', label: t('splitRules.editor.modes.mine') },
    { value: 'rule', label: t('splitRules.editor.modes.rule') },
    ...(allowManual ? [{ value: 'manual', label: t('splitRules.editor.modes.manual') }] : []),
  ];
  const ruleOptions = rules
    .filter((r) => r.archived_at === null || r.id === value.ruleId)
    .map((r) => ({
      value: r.id,
      label: r.archived_at ? t('splitRules.editor.archived', { name: r.name }) : r.name,
    }));

  const allOfMenu = others.length > 0 &&
    (value.mode === 'manual' || (!allowManual && value.mode === 'rule')) && (
      <Menu position="bottom-start" withinPortal>
        <Menu.Target>
          <Button
            variant="subtle"
            size="compact-sm"
            rightSection={<IconChevronDown size={14} aria-hidden="true" />}
            loading={createRule.isPending}
          >
            {t('splitRules.editor.allOf')}
          </Button>
        </Menu.Target>
        <Menu.Dropdown>
          {others.map((p) => (
            <Menu.Item
              key={p.id}
              onClick={() =>
                allowManual ? allOfManual(p) : void allOfRule({ id: p.id, name: p.name })
              }
            >
              {t('splitRules.editor.allOfPerson', { name: p.name })}
            </Menu.Item>
          ))}
        </Menu.Dropdown>
      </Menu>
    );

  return (
    <Stack gap="xs" className={classes.editor} role="group" aria-labelledby={labelId}>
      <div className={classes.head}>
        <Text id={labelId} size="sm" fw={500}>
          {t('splitRules.editor.label')}
        </Text>
        <SegmentedControl
          size="xs"
          aria-labelledby={labelId}
          value={value.mode}
          onChange={(mode) => set({ mode: mode as SplitMode })}
          data={modes}
        />
      </div>

      {value.mode === 'rule' && (
        <Select
          label={t('splitRules.editor.rule')}
          placeholder={t('splitRules.editor.rulePlaceholder')}
          data={ruleOptions}
          value={value.ruleId}
          onChange={(ruleId) => set({ ruleId })}
          allowDeselect={false}
          searchable
        />
      )}
      {value.mode === 'manual' && (
        <ManualSharesField rows={value.rows} onChange={(rows) => set({ rows })} />
      )}
      {allOfMenu}

      <SplitPreviewLine
        parts={parts.map((p) =>
          p.is_self ? { ...p, person_name: self?.name ?? p.person_name } : p,
        )}
        amountCents={amount}
        fromServer={server !== null}
      />
      {error && error !== 'noRule' && (
        <Text size="sm" c="red.8" role="alert">
          {t(`splitRules.editor.errors.${error}`)}
        </Text>
      )}
    </Stack>
  );
}
