import { MantineProvider } from '@mantine/core';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SearchBox } from '../components/SearchBox';

/** A URL só muda quando o teste manda (`setValue`), como numa máquina lenta. */
function renderBox(initial = '') {
  const onSearch = vi.fn<(value: string) => void>();
  const box = (value: string) => (
    <MantineProvider>
      <SearchBox label="Buscar" value={value} onSearch={onSearch} />
    </MantineProvider>
  );
  const { rerender } = render(box(initial));
  const sent = (value: string) => waitFor(() => expect(onSearch).toHaveBeenLastCalledWith(value));
  return {
    user: userEvent.setup(),
    input: screen.getByRole('searchbox', { name: 'Buscar' }),
    sent,
    setValue: (value: string) => rerender(box(value)),
  };
}

describe('SearchBox', () => {
  it('a busca anterior que chega atrasada à URL não apaga o que foi digitado depois (FE-171)', async () => {
    const { user, input, sent, setValue } = renderBox();
    await user.type(input, 'c');
    await sent('c');
    await user.type(input, 'afe');
    setValue('c');
    expect(input).toHaveValue('cafe');

    await sent('cafe');
    setValue('cafe');
    expect(input).toHaveValue('cafe');
  });

  it('duas buscas enviadas antes de a URL mudar: vale o último texto', async () => {
    const { user, input, sent, setValue } = renderBox();
    await user.type(input, 'ca');
    await sent('ca');
    await user.type(input, 'fe');
    await sent('cafe');
    setValue('ca');
    expect(input).toHaveValue('cafe');
    setValue('cafe');
    expect(input).toHaveValue('cafe');
  });

  it('mudança de fora troca o texto, mesmo para um valor já buscado', async () => {
    const { user, input, sent, setValue } = renderBox();
    await user.type(input, 'cafe');
    await sent('cafe');
    setValue('cafe');
    setValue('');
    expect(input).toHaveValue('');
    setValue('cafe');
    expect(input).toHaveValue('cafe');
  });
});
