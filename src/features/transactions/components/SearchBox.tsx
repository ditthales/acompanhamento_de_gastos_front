import { TextInput, type TextInputProps } from '@mantine/core';
import { useDebouncedCallback } from '@mantine/hooks';
import { IconSearch } from '@tabler/icons-react';
import { useState } from 'react';

export interface SearchBoxProps extends Omit<
  TextInputProps,
  'value' | 'onChange' | 'type' | 'label' | 'leftSection'
> {
  label: string;
  /** O texto que vale (o da URL). */
  value: string;
  /** Chamado 300 ms depois de parar de digitar. */
  onSearch: (value: string) => void;
}

/**
 * Campo de busca (FE-050, FE-120): o texto digitado fica aqui; a URL (e a consulta) só muda depois
 * da pausa.
 */
export function SearchBox({ label, value, onSearch, ...props }: SearchBoxProps) {
  const [text, setText] = useState(value);
  const [lastValue, setLastValue] = useState(value);
  if (value !== lastValue) {
    // Mudou por fora (ex.: "Limpar filtros" ou voltar no navegador).
    setLastValue(value);
    if (value !== text.trim()) setText(value);
  }
  const search = useDebouncedCallback((next: string) => onSearch(next.trim()), 300);

  return (
    <TextInput
      {...props}
      type="search"
      // O servidor aceita até 100 letras (BE-070).
      maxLength={100}
      aria-label={label}
      placeholder={label}
      leftSection={<IconSearch size={16} aria-hidden="true" />}
      value={text}
      onChange={(event) => {
        setText(event.currentTarget.value);
        search(event.currentTarget.value);
      }}
    />
  );
}
