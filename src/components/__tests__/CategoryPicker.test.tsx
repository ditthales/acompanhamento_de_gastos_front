import { screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { db, scoped } from '@/test/db';
import { makeCategory, mockId } from '@/test/factories';
import { MOCK_WS } from '@/test/handlers';
import { renderWithProviders } from '@/test/render';
import { CategoryPicker } from '../CategoryPicker';

const COMER_FORA = mockId('category', 7);
let stop = () => {};
afterEach(() => stop());

function Harness({
  onPick,
  scope,
}: {
  onPick: (id: string | null) => void;
  scope?: 'expense' | 'income';
}) {
  const [value, setValue] = useState<string | null>(null);
  return (
    <CategoryPicker
      value={value}
      scope={scope}
      onChange={(id) => {
        setValue(id);
        onPick(id);
      }}
    />
  );
}

function setup(scope?: 'expense' | 'income') {
  const onPick = vi.fn();
  const utils = renderWithProviders(<Harness onPick={onPick} scope={scope} />);
  stop = () => utils.store.stop();
  return { onPick, ...utils, input: screen.getByRole('textbox', { name: 'Categoria' }) };
}

/** Espera a lista de categorias chegar do mock. */
const loaded = () => waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull());

describe('CategoryPicker', () => {
  it('digitar cf + Enter seleciona "Comer fora" sem escolher na lista', async () => {
    const { user, input, onPick } = setup();
    await loaded();
    await user.type(input, 'cf{Enter}');
    expect(onPick).toHaveBeenLastCalledWith(COMER_FORA);
    expect(input).toHaveValue('Comer fora');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('código exato vence a opção destacada e funciona com a lista fechada', async () => {
    const { user, input, onPick } = setup();
    await loaded();
    // "T" é Transporte; ↓ destaca outra opção, mas Enter com o código exato escolhe Transporte.
    await user.type(input, 't{ArrowDown}{ArrowDown}{Enter}');
    expect(onPick).toHaveBeenLastCalledWith(mockId('category', 3));
    expect(input).toHaveValue('Transporte');
  });

  it('buscar "merc" acha "Mercado"', async () => {
    const { user, input } = setup();
    await loaded();
    await user.type(input, 'merc');
    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(1);
    expect(options[0]).toHaveAccessibleName('MC Mercado');
  });

  it('busca sem diferenciar acentos e mostra a árvore pai › filha', async () => {
    const { user, input, onPick } = setup();
    await loaded();
    await user.type(input, 'salario');
    expect(screen.getByRole('option', { name: 'SA Salário' })).toBeVisible();
    await user.clear(input);
    await user.type(input, 'gasol');
    await user.click(screen.getByRole('option', { name: 'TG Transporte › Gasolina' }));
    expect(onPick).toHaveBeenLastCalledWith(mockId('category', 10));
    expect(input).toHaveValue('Transporte › Gasolina');
  });

  it('scope="income" esconde despesas', async () => {
    db.categories.push(
      ...scoped(MOCK_WS, [
        makeCategory({ code: 'RE', name: 'Reembolso', scope: 'both', sort_order: 20 }),
      ]),
    );
    const { user, input } = setup('income');
    await loaded();
    await user.click(input);
    const names = screen.getAllByRole('option').map((o) => o.getAttribute('aria-label'));
    expect(names).toEqual(['ME Mesada', 'SA Salário', 'RE Reembolso']);
    await user.clear(input);
    await user.type(input, 'cf{Enter}');
    expect(input).toHaveValue('cf');
  });

  it('categoria arquivada não aparece', async () => {
    const archived = db.categories.find((c) => c.id === COMER_FORA)!;
    archived.archived_at = '2026-12-01T00:00:00Z';
    const { user, input, onPick } = setup();
    await loaded();
    await user.type(input, 'cf{Enter}');
    expect(onPick).not.toHaveBeenCalled();
    expect(screen.getByText('Nenhuma categoria encontrada.')).toBeVisible();
  });

  it('não tem violações de acessibilidade', async () => {
    const { user, input, container } = setup();
    await loaded();
    await user.click(input);
    expect(await axe(container)).toHaveNoViolations();
  });
});
