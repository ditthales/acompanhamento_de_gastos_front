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
  // Buscas daqui que ainda não chegaram à URL, da mais antiga para a mais nova.
  const [sent, setSent] = useState<readonly string[]>([]);
  if (value !== lastValue) {
    setLastValue(value);
    const own = sent.indexOf(value);
    if (own >= 0) {
      // É a busca daqui chegando, talvez atrasada: não apaga o que foi digitado depois (FE-171).
      setSent(sent.slice(own + 1));
    } else {
      // Mudou por fora (ex.: "Limpar filtros" ou voltar no navegador).
      setSent([]);
      if (value !== text.trim()) setText(value);
    }
  }
  const search = useDebouncedCallback((next: string) => {
    const trimmed = next.trim();
    setSent((current) => (trimmed === value ? [] : [...current, trimmed]));
    onSearch(trimmed);
  }, 300);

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
