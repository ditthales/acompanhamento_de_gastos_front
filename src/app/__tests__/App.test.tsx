import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '../App';

describe('App', () => {
  it('renderiza com os providers e mostra a moldura', async () => {
    const { container } = render(<App />);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Acompanhamento de gastos' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Em construção' })).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('mostra "não encontrado" com link para o início numa rota desconhecida', async () => {
    window.history.replaceState(null, '', '/rota-que-nao-existe');
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Página não encontrada.' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Voltar para o início' })).toHaveAttribute('href', '/');
  });
});
