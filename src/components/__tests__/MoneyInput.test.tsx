import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { MoneyInput } from '../MoneyInput';

/** O `Intl` pt-BR usa espaço não separável entre `R$` e o número. */
const plain = (text: string | null) => (text ?? '').replace(/\s/g, ' ');

function Harness({
  onValue,
  allowNegative,
  initial = null,
}: {
  onValue: (cents: number | null) => void;
  allowNegative?: boolean;
  initial?: number | null;
}) {
  const [value, setValue] = useState<number | null>(initial);
  return (
    <MantineProvider env="test">
      <MoneyInput
        label="Valor"
        value={value}
        allowNegative={allowNegative}
        onChange={(cents) => {
          setValue(cents);
          onValue(cents);
        }}
      />
      <button type="button" onClick={() => setValue(12345)}>
        reset
      </button>
    </MantineProvider>
  );
}

function setup(props: Partial<Parameters<typeof Harness>[0]> = {}) {
  const onValue = vi.fn();
  const user = userEvent.setup();
  const utils = render(<Harness onValue={onValue} {...props} />);
  return { user, onValue, input: screen.getByRole('textbox', { name: 'Valor' }), ...utils };
}

describe('MoneyInput', () => {
  it('digitar =100/3 mostra R$ 33,33 e entrega 3333', async () => {
    const { user, onValue, input } = setup();
    await user.type(input, '=100/3');
    expect(onValue).toHaveBeenLastCalledWith(3333);
    expect(plain(screen.getByText(/^= R\$/).textContent)).toBe('= R$ 33,33');
  });

  it('expressão inválida mostra erro e entrega null', async () => {
    const { user, onValue, input } = setup();
    await user.type(input, '=10/0');
    expect(onValue).toHaveBeenLastCalledWith(null);
    expect(screen.getByText('Divisão por zero.')).toBeVisible();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByText(/^= R\$/)).not.toBeInTheDocument();

    await user.clear(input);
    await user.type(input, '1+');
    expect(onValue).toHaveBeenLastCalledWith(null);
    expect(screen.getByText('Valor ou expressão inválida.')).toBeVisible();
  });

  it('negativo é recusado sem allowNegative', async () => {
    const { user, onValue, input } = setup();
    await user.type(input, '-50');
    expect(onValue).toHaveBeenLastCalledWith(null);
    expect(screen.getByText('Valor negativo não é permitido aqui.')).toBeVisible();
  });

  it('negativo passa com allowNegative (estorno)', async () => {
    const { user, onValue, input } = setup({ allowNegative: true });
    await user.type(input, '10*-2');
    expect(onValue).toHaveBeenLastCalledWith(-2000);
    expect(plain(screen.getByText(/^= /).textContent)).toBe('= -R$ 20,00');
  });

  it('campo vazio entrega null sem erro', async () => {
    const { user, onValue, input } = setup();
    await user.type(input, '5');
    await user.clear(input);
    expect(onValue).toHaveBeenLastCalledWith(null);
    expect(input).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('mostra o valor inicial e acompanha um valor novo vindo de fora', async () => {
    const { user, input } = setup({ initial: 28063 });
    expect(input).toHaveValue('280,63');
    await user.click(screen.getByRole('button', { name: 'reset' }));
    expect(input).toHaveValue('123,45');
  });

  it('o resultado fica numa região aria-live e não tem violações de acessibilidade', async () => {
    const { user, input, container } = setup();
    await user.type(input, '3367,51/12');
    expect(screen.getByText(/^= R\$/)).toHaveAttribute('aria-live', 'polite');
    expect(await axe(container)).toHaveNoViolations();
  });
});
