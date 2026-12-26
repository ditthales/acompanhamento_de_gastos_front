import { describe, expect, it } from 'vitest';
import { highlight } from '../highlight';

/** `Café` marcado vira `[Café]`. */
const show = (text: string, query: string) =>
  highlight(text, query)
    .map((p) => (p.match ? `[${p.text}]` : p.text))
    .join('');

describe('highlight (FE-120)', () => {
  it('ignora acento e maiúscula dos dois lados e devolve o texto original', () => {
    expect(show('Café da manhã', 'cafe')).toBe('[Café] da manhã');
    expect(show('cafe com leite', 'CAFÉ')).toBe('[cafe] com leite');
    expect(show('Troca do pneu', 'pneu')).toBe('Troca do [pneu]');
  });

  it('marca todas as vezes que o trecho aparece', () => {
    expect(show('Pão de queijo e pão', 'pao')).toBe('[Pão] de queijo e [pão]');
    expect(show('aaaa', 'aa')).toBe('[aa][aa]');
  });

  it('acento separado da letra fica dentro do trecho', () => {
    const decomposed = 'Café da manhã'.normalize('NFD');
    expect(show(decomposed, 'café')).toBe('[Café] da manhã'.normalize('NFD'));
  });

  it('emoji antes do trecho não desloca o destaque', () => {
    expect(show('🎂 Aniversário', 'aniversario')).toBe('🎂 [Aniversário]');
  });

  it('sem busca, sem achado ou sem texto', () => {
    expect(highlight('Mercado', '  ')).toEqual([{ text: 'Mercado', match: false }]);
    expect(highlight('Mercado', 'pneu')).toEqual([{ text: 'Mercado', match: false }]);
    expect(highlight('', 'pneu')).toEqual([]);
  });

  it('caracteres especiais são texto comum', () => {
    expect(show('Uber (volta) 50%', '(volta) 50%')).toBe('Uber [(volta) 50%]');
  });
});
