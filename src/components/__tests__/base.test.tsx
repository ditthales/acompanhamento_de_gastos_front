import { MantineProvider } from '@mantine/core';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { db } from '@/test/db';
import { makeAccount, mockId } from '@/test/factories';
import { renderWithProviders } from '@/test/render';
import { scoped } from '@/test/db';
import { MOCK_WS } from '@/test/handlers';
import { AccountPicker } from '../AccountPicker';
import { CategoryChip } from '../CategoryChip';
import { ConfirmDialog } from '../ConfirmDialog';
import { DataTable, type DataColumn } from '../DataTable';
import { EmptyState } from '../EmptyState';
import { MoneyText } from '../MoneyText';
import { PersonPicker } from '../PersonPicker';
import { toast } from '../Toast';

const plain = (text: string | null) => (text ?? '').replace(/\s/g, ' ');
const withMantine = (ui: ReactNode) => render(<MantineProvider env="test">{ui}</MantineProvider>);

let stop = () => {};
afterEach(() => stop());

describe('CategoryChip', () => {
  it('cor clara usa texto escuro', () => {
    withMantine(
      <CategoryChip category={{ code: 'SA', name: 'Salário', color: '#FFD966' }} data-testid="c" />,
    );
    const chip = screen.getByTestId('c');
    expect(chip).toHaveStyle({ color: 'rgb(0, 0, 0)', backgroundColor: 'rgb(255, 217, 102)' });
    expect(chip).toHaveTextContent('SASalário');
  });

  it('cor escura usa texto branco e sem cor usa o cinza neutro', () => {
    withMantine(
      <>
        <CategoryChip
          category={{ code: 'NU', name: 'Nubank', color: '#820AD1' }}
          data-testid="dark"
        />
        <CategoryChip
          category={{ code: '?', name: 'Sem categoria', color: null }}
          codeOnly
          data-testid="none"
        />
      </>,
    );
    expect(screen.getByTestId('dark')).toHaveStyle({ color: 'rgb(255, 255, 255)' });
    const neutral = screen.getByTestId('none');
    expect(neutral).toHaveStyle({ backgroundColor: 'rgb(206, 212, 218)', color: 'rgb(0, 0, 0)' });
    expect(neutral).toHaveAttribute('title', 'Sem categoria');
  });
});

describe('MoneyText', () => {
  it('formata com formatMoney e colore só com tone="auto"', () => {
    withMantine(
      <>
        <MoneyText cents={-35000} data-testid="neg" />
        <MoneyText cents={-35000} tone="auto" data-testid="neg-auto" />
        <MoneyText cents={500000} tone="auto" income sign="always" data-testid="income" />
      </>,
    );
    expect(plain(screen.getByTestId('neg').textContent)).toBe('-R$ 350,00');
    const color = (id: string) => screen.getByTestId(id).style.getPropertyValue('color');
    expect(color('neg')).toBe('');
    expect(color('neg-auto')).toBe('var(--mantine-color-red-8)');
    expect(plain(screen.getByTestId('income').textContent)).toBe('+R$ 5.000,00');
    expect(color('income')).toBe('var(--mantine-color-teal-8)');
  });
});

describe('EmptyState', () => {
  it('mostra título, texto e a ação principal', async () => {
    const onClick = vi.fn();
    const { container } = withMantine(
      <EmptyState
        title="Nenhum lançamento"
        description="Registre o primeiro gasto do ciclo."
        action={{ label: 'Novo lançamento', onClick }}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Nenhum lançamento' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Novo lançamento' }));
    expect(onClick).toHaveBeenCalledOnce();
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('ConfirmDialog', () => {
  function Harness({ onConfirm, onCancel }: { onConfirm: () => void; onCancel: () => void }) {
    const [opened, setOpened] = useState(true);
    return (
      <MantineProvider env="test">
        <ConfirmDialog
          opened={opened}
          title="Excluir lançamento?"
          message="O lançamento some do ciclo e dos totais."
          confirmLabel="Excluir"
          onConfirm={onConfirm}
          onCancel={() => {
            setOpened(false);
            onCancel();
          }}
        />
      </MantineProvider>
    );
  }

  it('Cancelar não chama onConfirm', async () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(<Harness onConfirm={onConfirm} onCancel={onCancel} />);
    const dialog = screen.getByRole('dialog', { name: 'Excluir lançamento?' });
    expect(within(dialog).getByText('O lançamento some do ciclo e dos totais.')).toBeVisible();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('foco começa no botão seguro e Esc cancela', async () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(<Harness onConfirm={onConfirm} onCancel={onCancel} />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancelar' })).toHaveFocus());
    await userEvent.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('Confirmar chama onConfirm e não tem violações de acessibilidade', async () => {
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} onCancel={vi.fn()} />);
    expect(await axe(document.body)).toHaveNoViolations();
    await userEvent.click(screen.getByRole('button', { name: 'Excluir' }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });
});

interface Row {
  id: string;
  name: string;
  amount: number;
}
const rows: Row[] = [
  { id: '1', name: 'Mercado', amount: 12990 },
  { id: '2', name: 'Uber', amount: 2350 },
  { id: '3', name: 'Estorno', amount: -1000 },
];
const columns: DataColumn<Row>[] = [
  { key: 'name', header: 'Descrição', render: (r) => r.name },
  {
    key: 'amount',
    header: 'Valor',
    align: 'right',
    render: (r) => <MoneyText cents={r.amount} />,
    sum: (r) => r.amount,
  },
];

describe('DataTable', () => {
  it('rodapé soma a coluna de valor', async () => {
    const { container } = withMantine(
      <DataTable label="Lançamentos" columns={columns} rows={rows} rowKey={(r) => r.id} />,
    );
    const table = screen.getByRole('table', { name: 'Lançamentos' });
    const [, footer] = within(table).getAllByRole('rowgroup').slice(1);
    const cells = within(footer!).getAllByRole('cell');
    expect(cells[0]).toHaveTextContent('Total');
    expect(plain(cells[1]!.textContent)).toBe('R$ 143,40');
    expect(within(table).getAllByRole('row')).toHaveLength(5);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('sem linhas mostra o estado vazio', () => {
    withMantine(<DataTable label="Lançamentos" columns={columns} rows={[]} rowKey={(r) => r.id} />);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Nada por aqui ainda.' })).toBeVisible();
  });

  it('no celular vira lista de cartões, com o total no fim', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query === '(max-width: 40em)',
          media: query,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }) as unknown as MediaQueryList,
    );
    withMantine(
      <DataTable label="Lançamentos" columns={columns} rows={rows} rowKey={(r) => r.id} />,
    );
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Lançamentos' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(4);
    expect(within(items[0]!).getByText('Mercado')).toBeVisible();
    expect(plain(items[3]!.textContent)).toBe('Total · ValorR$ 143,40');
  });
});

describe('AccountPicker', () => {
  it('lista contas ativas agrupadas por tipo', async () => {
    db.accounts.push(
      ...scoped(MOCK_WS, [
        makeAccount({ name: 'Empréstimo Caixa', kind: 'loan', sort_order: 9 }),
        makeAccount({ name: 'Cartão antigo', archived_at: '2026-01-01T00:00:00Z' }),
      ]),
    );
    const onChange = vi.fn();
    const utils = renderWithProviders(<AccountPicker value={null} onChange={onChange} />);
    stop = () => utils.store.stop();
    const input = screen.getByRole('combobox', { name: 'Conta' });
    await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull());
    await utils.user.click(input);
    const listbox = screen.getByRole('listbox');
    expect(within(listbox).getByText('Cartões')).toBeVisible();
    expect(within(listbox).getByText('Contas')).toBeVisible();
    expect(within(listbox).getByText('Empréstimos')).toBeVisible();
    expect(within(listbox).queryByText('Cartão antigo')).not.toBeInTheDocument();
    await utils.user.click(within(listbox).getByRole('option', { name: 'Nubank' }));
    expect(onChange).toHaveBeenCalledWith(
      mockId('account', 2),
      expect.objectContaining({ name: 'Nubank' }),
    );
    expect(await axe(utils.container)).toHaveNoViolations();
  });

  it('filtra pelos tipos pedidos', async () => {
    const utils = renderWithProviders(
      <AccountPicker value={null} onChange={vi.fn()} kinds={['checking']} />,
    );
    stop = () => utils.store.stop();
    await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull());
    await utils.user.click(screen.getByRole('combobox', { name: 'Conta' }));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Conta corrente']);
  });
});

describe('PersonPicker', () => {
  it('mostra "eu" e o esconde com excludeSelf', async () => {
    const utils = renderWithProviders(
      <>
        <PersonPicker label="Quem" value={null} onChange={vi.fn()} />
        <PersonPicker label="Outra pessoa" value={null} onChange={vi.fn()} excludeSelf />
      </>,
    );
    stop = () => utils.store.stop();
    await waitFor(() => expect(screen.queryAllByRole('progressbar')).toHaveLength(0));
    await utils.user.click(screen.getByRole('combobox', { name: 'Quem' }));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Ana (eu)',
      'Bruno',
      'Mãe',
      'Parceira',
    ]);
    await utils.user.keyboard('{Escape}');
    await utils.user.click(screen.getByRole('combobox', { name: 'Outra pessoa' }));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Bruno',
      'Mãe',
      'Parceira',
    ]);
  });
});

describe('Toast', () => {
  it('sucesso com Desfazer chama o undo e some; erro aparece', async () => {
    const utils = renderWithProviders(<div />);
    stop = () => utils.store.stop();
    const onUndo = vi.fn();
    act(() => {
      toast.success('Lançamento pago', { onUndo });
      toast.error('Não foi possível salvar.');
    });
    expect(await screen.findByText('Lançamento pago')).toBeVisible();
    expect(screen.getByText('Não foi possível salvar.')).toBeVisible();
    await utils.user.click(screen.getByRole('button', { name: 'Desfazer' }));
    expect(onUndo).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByText('Lançamento pago')).not.toBeInTheDocument());
    act(() => toast.clear());
  });
});
