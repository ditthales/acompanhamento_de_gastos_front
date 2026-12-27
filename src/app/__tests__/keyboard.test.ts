import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { watchKeyboard } from '../keyboard';

const viewport = Object.assign(new EventTarget(), { height: 768, offsetTop: 0 });
const root = document.documentElement;

/** O teclado muda a altura visível, e não a da janela. */
function resize(height: number, offsetTop = 0) {
  Object.assign(viewport, { height, offsetTop });
  viewport.dispatchEvent(new Event('resize'));
}
const field = (label: string) => screen.getByLabelText(label);

beforeAll(() => {
  vi.stubGlobal('visualViewport', viewport);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  expect(watchKeyboard()).toBe(false); // computador
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  expect(watchKeyboard()).toBe(true);
});
afterAll(() => vi.unstubAllGlobals());

let submitted: number;
beforeEach(() => {
  submitted = 0;
  resize(768);
  document.body.innerHTML = `
    <form aria-label="Conta">
      <input aria-label="Nome" />
      <input aria-label="Senha antiga" disabled />
      <input type="checkbox" aria-label="Lembrar" />
      <input aria-label="Categoria" role="combobox" aria-haspopup="listbox" />
      <input aria-label="Valor" />
      <button type="submit">Salvar</button>
    </form>
    <input aria-label="Busca" enterkeyhint="search" />`;
  screen.getByRole('form').addEventListener('submit', (event) => {
    event.preventDefault();
    submitted += 1;
  });
});

describe('teclado do celular (FE-151)', () => {
  it('com ele aberto, marca a página e diz a parte visível; ao fechar, desfaz', () => {
    field('Nome').focus();
    expect(root).not.toHaveAttribute('data-keyboard');
    resize(400, 12);
    expect(root).toHaveAttribute('data-keyboard');
    expect(root.style.getPropertyValue('--visible-height')).toBe('400px');
    expect(root.style.getPropertyValue('--visible-top')).toBe('12px');
    resize(768);
    expect(root).not.toHaveAttribute('data-keyboard');
  });

  it('sem campo em foco, a tela encolher não é teclado', () => {
    resize(400);
    expect(root).not.toHaveAttribute('data-keyboard');
  });

  it('a tecla leva ao próximo campo e, no último, envia', async () => {
    const user = userEvent.setup();
    await user.click(field('Nome'));
    expect(field('Nome')).toHaveAttribute('enterkeyhint', 'next');
    await user.keyboard('{Enter}');
    expect(field('Categoria')).toHaveFocus();
    // Numa lista de opções, a tecla é da lista.
    expect(field('Categoria')).not.toHaveAttribute('enterkeyhint');
    expect(submitted).toBe(0);

    await user.click(field('Valor'));
    expect(field('Valor')).toHaveAttribute('enterkeyhint', 'done');
    await user.keyboard('{Enter}');
    expect(submitted).toBe(1);
  });

  it('respeita a tecla que a tela escolheu', async () => {
    const user = userEvent.setup();
    await user.click(field('Busca'));
    expect(field('Busca')).toHaveAttribute('enterkeyhint', 'search');
  });
});
