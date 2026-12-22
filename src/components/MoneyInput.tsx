import { Text, TextInput, type TextInputProps } from '@mantine/core';
import { useId, useState, type ChangeEvent } from 'react';
import { t } from '@/i18n/pt-BR';
import { evalMoneyExpression } from '@/lib/expression';
import {
  formatMoney,
  formatMoneyInput,
  MONEY_TEXT_MAX_LENGTH,
  moneyErrorMessage,
  type MoneyResult,
} from '@/lib/money';

export interface MoneyInputProps extends Omit<
  TextInputProps,
  'value' | 'onChange' | 'defaultValue' | 'type'
> {
  /** Centavos, ou `null` quando vazio ou inválido. */
  value: number | null;
  onChange: (cents: number | null) => void;
  /** Aceita valor negativo (estornos). Sem isso, negativo é recusado. */
  allowNegative?: boolean;
  /** Mudar este número descarta o que foi digitado e volta a mostrar o `value` (Esc numa lista). */
  revision?: number;
  /** Mostra o resultado só quando o texto é uma conta, sem reservar a linha embaixo do campo. */
  compactPreview?: boolean;
}

type Reading = { cents: number; error: null } | { cents: null; error: string | null };

function read(text: string, allowNegative: boolean): Reading {
  if (text.trim() === '') return { cents: null, error: null };
  const result: MoneyResult = evalMoneyExpression(text);
  if (!result.ok) return { cents: null, error: moneyErrorMessage(result.error) };
  if (result.cents < 0 && !allowNegative) {
    return { cents: null, error: t('components.moneyInput.negative') };
  }
  return { cents: result.cents, error: null };
}

const IS_EXPRESSION = /[=+*/()]|\d\s*-/;

/**
 * Campo de valor que aceita expressão, como a célula da planilha (`=3367,51/12`). Guarda o texto
 * livre e entrega centavos (ou `null`) a cada mudança; o resultado aparece embaixo (`= R$ 280,63`),
 * numa região `aria-live`. Feito para o `Controller` do React Hook Form (`value`/`onChange`/`onBlur`).
 * Campo vazio entrega `null` sem erro: obrigatoriedade é do formulário.
 */
export function MoneyInput({
  value,
  onChange,
  allowNegative = false,
  revision = 0,
  compactPreview = false,
  error,
  description,
  ...props
}: MoneyInputProps) {
  const previewId = useId();
  const [text, setText] = useState(() => (value === null ? '' : formatMoneyInput(value)));
  // O último valor entregue: se o `value` de fora mudar para outro (reset do formulário), o texto
  // passa a ser o valor novo.
  const [emitted, setEmitted] = useState<number | null>(value);
  const [seenRevision, setSeenRevision] = useState(revision);
  if (value !== emitted || revision !== seenRevision) {
    setEmitted(value);
    setSeenRevision(revision);
    setText(value === null ? '' : formatMoneyInput(value));
  }

  const reading = read(text, allowNegative);
  const preview =
    reading.cents !== null && text.trim() !== '' && (!compactPreview || IS_EXPRESSION.test(text))
      ? t('components.moneyInput.preview', { value: formatMoney(reading.cents) })
      : null;

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const next = event.currentTarget.value;
    setText(next);
    const { cents } = read(next, allowNegative);
    setEmitted(cents);
    onChange(cents);
  };

  return (
    <TextInput
      {...props}
      inputMode="decimal"
      autoComplete="off"
      maxLength={MONEY_TEXT_MAX_LENGTH}
      value={text}
      onChange={handleChange}
      error={reading.error ?? error}
      description={description}
      inputContainer={(children) => (
        <>
          {children}
          <Text
            id={previewId}
            size="xs"
            c="dimmed"
            mt={compactPreview && !preview ? 0 : 4}
            aria-live="polite"
            mih={compactPreview ? undefined : '1.2em'}
          >
            {preview}
          </Text>
        </>
      )}
    />
  );
}
