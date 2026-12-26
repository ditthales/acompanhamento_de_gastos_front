import { TextInput } from '@mantine/core';
import { useState } from 'react';

export interface PeriodFieldProps {
  label: string;
  /** `YYYY-MM-DD` ou `null`. */
  value: string | null;
  onChange: (value: string | null) => void;
  error?: string;
  className?: string;
}

/**
 * Uma ponta do período (FE-120). O campo de data do navegador entrega o ano pela metade enquanto se
 * digita (`0002`, `0020`…): só sobe quando o ano faz sentido, ou quando o campo fica vazio.
 */
export function PeriodField({ label, value, onChange, error, className }: PeriodFieldProps) {
  const [text, setText] = useState(value ?? '');
  const [lastValue, setLastValue] = useState(value);
  if (value !== lastValue) {
    setLastValue(value);
    setText(value ?? '');
  }
  return (
    <TextInput
      type="date"
      className={className}
      aria-label={label}
      leftSection={<span aria-hidden="true">{label}</span>}
      leftSectionWidth={44}
      value={text}
      error={error}
      onChange={(event) => {
        const next = event.currentTarget.value;
        setText(next);
        if (next === '') onChange(null);
        else if (/^(19|20)/.test(next)) onChange(next);
      }}
    />
  );
}
