import { ActionIcon, Button, Group, NumberInput, SegmentedControl, Stack } from '@mantine/core';
import { IconPlus, IconX } from '@tabler/icons-react';
import { MoneyInput } from '@/components/MoneyInput';
import { PersonPicker } from '@/components/PersonPicker';
import { t } from '@/i18n/pt-BR';
import { newRow, type ManualRow } from '../lib/split-editor';
import classes from './SplitEditor.module.css';

/**
 * Partes manuais (FE-052): uma linha por pessoa (sem "eu"), com valor em R$ ou %. O valor é
 * digitado positivo; num estorno, a parte sai negativa junto com o lançamento.
 */
export function ManualSharesField({
  rows,
  payer,
  onChange,
}: {
  rows: ManualRow[];
  /** Quem pagou, se não fui eu: a única pessoa que pode ter parte (FE-081). */
  payer?: { id: string; name: string };
  onChange: (rows: ManualRow[]) => void;
}) {
  const update = (key: string, patch: Partial<ManualRow>) =>
    onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const taken = (key: string) => rows.filter((r) => r.key !== key).map((r) => r.person_id);

  return (
    <Stack gap="xs">
      {rows.map((row) => {
        const name = row.person_name || t('splitRules.editor.someone');
        return (
          <div key={row.key} className={classes.manualRow}>
            <PersonPicker
              excludeSelf
              onlyId={payer?.id}
              label={t('splitRules.editor.person')}
              labelProps={{ className: classes.srOnlyLabel }}
              value={row.person_id}
              onChange={(id, person) =>
                update(row.key, { person_id: id, person_name: person?.name ?? '' })
              }
              error={row.person_id && taken(row.key).includes(row.person_id) ? true : undefined}
            />
            <SegmentedControl
              size="xs"
              aria-label={t('splitRules.editor.unit')}
              value={row.unit}
              onChange={(unit) =>
                update(row.key, { unit: unit === 'percent' ? 'percent' : 'amount' })
              }
              data={[
                { value: 'amount', label: t('splitRules.editor.unitAmount') },
                { value: 'percent', label: t('splitRules.editor.unitPercent') },
              ]}
            />
            {row.unit === 'amount' ? (
              <MoneyInput
                aria-label={t('splitRules.editor.amount', { name })}
                value={row.amount_cents}
                onChange={(cents) => update(row.key, { amount_cents: cents })}
              />
            ) : (
              <NumberInput
                aria-label={t('splitRules.editor.percent', { name })}
                value={row.percent ?? ''}
                onChange={(v) => update(row.key, { percent: typeof v === 'number' ? v : null })}
                min={0}
                max={100}
                decimalScale={4}
                decimalSeparator=","
                suffix="%"
                hideControls
              />
            )}
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label={t('splitRules.editor.remove', { name })}
              onClick={() => onChange(rows.filter((r) => r.key !== row.key))}
            >
              <IconX size={16} aria-hidden="true" />
            </ActionIcon>
          </div>
        );
      })}
      {!(payer && rows.some((r) => r.person_id === payer.id)) && (
        <Group>
          <Button
            variant="subtle"
            size="compact-sm"
            leftSection={<IconPlus size={14} aria-hidden="true" />}
            onClick={() => onChange([...rows, newRow(payer)])}
          >
            {t('splitRules.editor.add')}
          </Button>
        </Group>
      )}
    </Stack>
  );
}
