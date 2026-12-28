import { Button, Menu, SegmentedControl, Select, Stack, Text } from '@mantine/core';
import { IconChevronDown } from '@tabler/icons-react';
import { useId } from 'react';
import { usePeople } from '@/features/people/api';
import { t } from '@/i18n/pt-BR';
import { useSplitParts } from '../hooks/useSplitParts';
import { useSplitRuleList } from '../hooks/useSplitRules';
import {
  newRow,
  splitError,
  thirdParties,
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
  /** A que valor as partes manuais se referem, quando não é óbvio (a parcela, FE-128). */
  manualHint?: string;
  /** Quem pagou, se não fui eu: só essa pessoa e "eu" podem ter parte (FE-081). */
  payer?: { id: string; name: string };
}

/**
 * Editor de divisão (FE-052): de quem é cada parte de um gasto. "Só meu", "Usar regra" (com a
 * prévia do servidor, `GET …/preview`, 300 ms depois do último valor) ou "Manual" (pessoas e
 * valores ou %, "eu" com o resto). A pré-visualização fica sempre à vista e a soma bate com o
 * valor. O corpo do lançamento sai de `toSplitBody`; a validação, de `splitError`.
 */
export function SplitEditor({ amountCents, value, onChange, manualHint, payer }: SplitEditorProps) {
  const labelId = useId();
  const amount = amountCents ?? 0;
  const rules = useSplitRuleList().data ?? [];
  const people = usePeople().data ?? [];
  const others = people.filter(
    (p) => !p.is_self && p.archived_at === null && (!payer || p.id === payer.id),
  );
  const rule = rules.find((r) => r.id === value.ruleId) ?? null;

  const { parts, fromServer, later } = useSplitParts(value, amount);
  const intruders = thirdParties(value, rule, payer?.id ?? null);

  const set = (patch: Partial<SplitState>) => onChange({ ...value, ...patch, touched: true });
  const error = splitError(value, amountCents);

  // Em %, para continuar sendo tudo da pessoa se o valor mudar depois.
  const allOf = (person: { id: string; name: string }) =>
    set({ mode: 'manual', rows: [{ ...newRow(person), unit: 'percent', percent: 100 }] });

  const modes = [
    { value: 'mine', label: t('splitRules.editor.modes.mine') },
    { value: 'rule', label: t('splitRules.editor.modes.rule') },
    { value: 'manual', label: t('splitRules.editor.modes.manual') },
  ];
  const ruleOptions = rules
    .filter((r) => r.archived_at === null || r.id === value.ruleId)
    .map((r) => ({
      value: r.id,
      label: r.archived_at ? t('splitRules.editor.archived', { name: r.name }) : r.name,
    }));

  const allOfMenu = value.mode === 'manual' && others.length > 0 && (
    <Menu position="bottom-start" withinPortal>
      <Menu.Target>
        <Button
          variant="subtle"
          size="compact-sm"
          style={{ alignSelf: 'flex-start' }}
          rightSection={<IconChevronDown size={14} aria-hidden="true" />}
        >
          {t('splitRules.editor.allOf')}
        </Button>
      </Menu.Target>
      <Menu.Dropdown>
        {others.map((p) => (
          <Menu.Item key={p.id} onClick={() => allOf(p)}>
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
        <>
          {manualHint && (
            <Text size="sm" c="dimmed">
              {manualHint}
            </Text>
          )}
          <ManualSharesField rows={value.rows} payer={payer} onChange={(rows) => set({ rows })} />
        </>
      )}
      {allOfMenu}

      {/* Manual em R$ sem o valor do gasto: "eu" ficaria negativo (FE-170). */}
      {(value.mode !== 'manual' || amountCents !== null) && (
        <SplitPreviewLine
          parts={parts}
          amountCents={amount}
          fromServer={fromServer}
          later={later}
        />
      )}
      {payer && intruders.length > 0 && (
        <Text size="sm" c="red.8" role="alert">
          {t('splitRules.editor.errors.thirdParty', {
            payer: payer.name,
            names: intruders.join(', '),
          })}
        </Text>
      )}
      {error && error !== 'noRule' && (
        <Text size="sm" c="red.8" role="alert">
          {t(`splitRules.editor.errors.${error}`)}
        </Text>
      )}
    </Stack>
  );
}
