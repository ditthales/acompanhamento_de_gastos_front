import { Select, TextInput } from '@mantine/core';
import { useState } from 'react';
import { useRecentCycles } from '@/features/cycles/api';
import { t } from '@/i18n/pt-BR';
import { addMonths, monthsBetween } from '@/lib/dates';
import { LAST_OPTIONS, MAX_MONTHS, periodProblem, type Period } from '../lib/compare-params';
import type { ComparedCycle } from '../types';

const RANGE = 'intervalo';
const month = (iso: string) => iso.slice(0, 7);

/**
 * Período da comparação (FE-121): os últimos ciclos ou um intervalo de meses. O intervalo começa no
 * que está na tela e vai até o ciclo mais novo, para já mostrar os planejados.
 */
export function PeriodPicker({
  period,
  shown,
  onChange,
}: {
  period: Period;
  shown: readonly ComparedCycle[];
  onChange: (period: Period) => void;
}) {
  const newest = useRecentCycles().data?.[0];
  const range = 'from' in period ? period : null;
  const problem = periodProblem(period);

  const openRange = () => {
    const first = shown[0]?.reference_month ?? newest?.reference_month;
    const to = newest?.reference_month ?? shown.at(-1)?.reference_month;
    if (!first || !to) return;
    const from = monthsBetween(first, to) >= MAX_MONTHS ? addMonths(to, 1 - MAX_MONTHS) : first;
    onChange({ from: month(from), to: month(to) });
  };

  return (
    <>
      <Select
        aria-label={t('compare.period.label')}
        w={{ base: '100%', xs: 190 }}
        allowDeselect={false}
        value={range ? RANGE : String((period as { last: number }).last)}
        data={[
          ...LAST_OPTIONS.map((n) => ({
            value: String(n),
            label: t('compare.period.last', { count: n }),
          })),
          { value: RANGE, label: t('compare.period.range') },
        ]}
        onChange={(value) => {
          if (value === RANGE) openRange();
          else onChange({ last: LAST_OPTIONS.find((n) => String(n) === value) ?? 6 });
        }}
      />
      {range && (
        <>
          <MonthField
            label={t('compare.period.from')}
            value={range.from}
            onChange={(from) => onChange({ ...range, from })}
          />
          <MonthField
            label={t('compare.period.to')}
            value={range.to}
            onChange={(to) => onChange({ ...range, to })}
            error={problem ? t(`compare.period.${problem}`, { max: MAX_MONTHS }) : undefined}
          />
        </>
      )}
    </>
  );
}

/** O navegador entrega o ano pela metade enquanto se digita: só sobe um mês completo. */
function MonthField({
  label,
  value,
  onChange,
  error,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
}) {
  const [text, setText] = useState(value);
  const [lastValue, setLastValue] = useState(value);
  if (value !== lastValue) {
    setLastValue(value);
    setText(value);
  }
  return (
    <TextInput
      type="month"
      w={{ base: '100%', xs: 210 }}
      aria-label={label}
      leftSection={<span aria-hidden="true">{label}</span>}
      leftSectionWidth={44}
      value={text}
      error={error}
      onChange={(event) => {
        const next = event.currentTarget.value;
        setText(next);
        if (/^(19|20)\d{2}-\d{2}$/.test(next)) onChange(next);
      }}
    />
  );
}
