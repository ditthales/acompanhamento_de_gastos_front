import { ActionIcon, Input, NumberInput, Select, Text, Tooltip } from '@mantine/core';
import { IconX } from '@tabler/icons-react';
import { useMemo } from 'react';
import {
  Controller,
  useFieldArray,
  useWatch,
  type Control,
  type FieldErrors,
} from 'react-hook-form';
import { MoneyInput } from '@/components/MoneyInput';
import { usePeople } from '@/features/people/api';
import { t } from '@/i18n/pt-BR';
import { percentSum } from '@/lib/split';
import { formatPercentNumber, MAX_PARTICIPANTS, type SplitRuleFormValues } from '../schemas';
import classes from './ParticipantsField.module.css';

/** Mensagem da lista inteira: o `zodResolver` põe em `participants.root`; o servidor, na raiz. */
export function participantsError(errors: FieldErrors<SplitRuleFormValues>): string | undefined {
  const e = errors.participants as { message?: string; root?: { message?: string } } | undefined;
  return e?.root?.message ?? e?.message;
}

/**
 * Participantes da regra (FE-023): uma linha por pessoa, com o campo que o método pede (renda
 * ou %), e "Adicionar pessoa" com as pessoas ativas que ainda não estão. "Você" entra por padrão
 * e só pode sair no método Percentual (BE-041, `self_required`).
 */
export function ParticipantsField({
  control,
  errors,
}: {
  control: Control<SplitRuleFormValues>;
  errors: FieldErrors<SplitRuleFormValues>;
}) {
  const { fields, append, remove } = useFieldArray({ control, name: 'participants' });
  const method = useWatch({ control, name: 'method' });
  const values = useWatch({ control, name: 'participants' });
  const people = usePeople();

  const available = useMemo(() => {
    const taken = new Set(values.map((p) => p.person_id));
    return (people.data ?? []).filter((p) => p.archived_at === null && !taken.has(p.id));
  }, [people.data, values]);

  const listError = participantsError(errors);
  const full = fields.length >= MAX_PARTICIPANTS;

  return (
    <Input.Wrapper
      label={t('splitRules.fields.participants')}
      labelElement="div"
      error={listError}
      classNames={{ error: classes.listError }}
    >
      <ul className={classes.list}>
        {fields.map((field, index) => {
          const row = values[index] ?? field;
          const display = row.is_self
            ? `${row.person_name} ${t('splitRules.selfSuffix')}`
            : row.person_name;
          return (
            <li key={field.id} className={classes.row}>
              <Text className={classes.name} fw={500} truncate>
                {display}
              </Text>
              <div className={classes.value}>
                {method === 'income_proportional' && (
                  <Controller
                    control={control}
                    name={`participants.${index}.income_cents`}
                    render={({ field: f, fieldState }) => (
                      <MoneyInput
                        aria-label={t('splitRules.fields.income', { name: row.person_name })}
                        placeholder="0,00"
                        leftSection="R$"
                        value={f.value}
                        onChange={f.onChange}
                        onBlur={f.onBlur}
                        error={fieldState.error?.message}
                      />
                    )}
                  />
                )}
                {method === 'percent' && (
                  <Controller
                    control={control}
                    name={`participants.${index}.percent`}
                    render={({ field: f, fieldState }) => (
                      <NumberInput
                        aria-label={t('splitRules.fields.percent', { name: row.person_name })}
                        rightSection="%"
                        decimalSeparator=","
                        thousandSeparator={false}
                        decimalScale={4}
                        min={0}
                        max={100}
                        allowNegative={false}
                        hideControls
                        value={f.value ?? ''}
                        onChange={(v) => f.onChange(typeof v === 'number' ? v : null)}
                        onBlur={f.onBlur}
                        error={fieldState.error?.message}
                      />
                    )}
                  />
                )}
                {method === 'equal' && (
                  <Text size="sm" c="dimmed" className={classes.equal}>
                    {t('splitRules.fields.equalShare')}
                  </Text>
                )}
              </div>
              {(!row.is_self || method === 'percent') && (
                <Tooltip label={t('splitRules.fields.remove', { name: row.person_name })}>
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    className={classes.remove}
                    aria-label={t('splitRules.fields.remove', { name: row.person_name })}
                    onClick={() => remove(index)}
                  >
                    <IconX size={16} aria-hidden="true" />
                  </ActionIcon>
                </Tooltip>
              )}
            </li>
          );
        })}
      </ul>

      {method === 'percent' && values.length > 0 && (
        <Text size="xs" c="dimmed" ta="right" mt={4} className={classes.total}>
          {t('splitRules.fields.percentTotal', {
            value: formatPercentNumber(percentSum(values)),
          })}
        </Text>
      )}

      {!full && (
        <Select
          mt="xs"
          aria-label={t('splitRules.fields.addPerson')}
          placeholder={
            available.length === 0
              ? t('splitRules.fields.noMorePeople')
              : t('splitRules.fields.addPersonPlaceholder')
          }
          disabled={available.length === 0}
          data={available.map((p) => ({ value: p.id, label: p.name }))}
          value={null}
          searchable
          onChange={(id) => {
            const person = available.find((p) => p.id === id);
            if (!person) return;
            append({
              person_id: person.id,
              person_name: person.name,
              is_self: person.is_self,
              percent: null,
              income_cents: null,
            });
          }}
        />
      )}
    </Input.Wrapper>
  );
}
