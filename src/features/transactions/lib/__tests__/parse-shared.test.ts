import { describe, expect, it } from 'vitest';
import { parseShared, sharedFrom } from '../parse-shared';

describe('Texto compartilhado (FE-155)', () => {
  it('o exemplo da issue', () => {
    expect(parseShared({ text: 'Compra aprovada: R$ 45,90 em PADARIA DO ZÉ' })).toEqual({
      description: 'Compra aprovada: em PADARIA DO ZÉ',
      amount_cents: 4590,
      notes: '',
    });
  });

  it.each([
    ['R$ 1.234,56 no mercado', 123456],
    ['R$45,90', 4590],
    ['R$\u00a045', 4500],
    ['Total: R$ 100,00.', 10000],
    ['Pagou R$ 45,9', 4590],
    ['R$ 1.500 de aluguel', 150000],
    // Com certeza de quanto é, ou nada.
    ['R$ 45.90 no débito', null],
    ['R$ 1.234.56', null],
    ['Gastei 45,90', null],
    ['US$ 45,90', null],
    ['R$ 0,00', null],
    ['R$ 45.90, desconto de R$ 5,00', null],
  ])('%s', (text, cents) => {
    expect(parseShared({ text }).amount_cents).toBe(cents);
  });

  it('com mais de um valor, usa o primeiro e deixa o texto inteiro nas notas', () => {
    const text = 'Compra de R$ 10,00. Limite: R$ 900,00';
    expect(parseShared({ text })).toEqual({
      description: 'Compra de . Limite: R$ 900,00',
      amount_cents: 1000,
      notes: text,
    });
  });

  it('muito longo é cortado, sem partir um emoji, e o começo inteiro fica nas notas', () => {
    const { description, notes } = parseShared({ text: 'a'.repeat(139) + '🍞'.repeat(2000) });
    expect(description).toBe('a'.repeat(139));
    expect(notes.length).toBeLessThanOrEqual(1000);
    // Metade de um emoji faria isto falhar.
    expect(() => encodeURIComponent(notes)).not.toThrow();
  });

  it('HTML e linhas viram texto em uma linha', () => {
    expect(parseShared({ text: '<b>Pão</b>\n\n<script>x</script>\u202e' }).description).toBe(
      '<b>Pão</b> <script>x</script>',
    );
  });

  it('só o título, só o link, e o link junto do texto', () => {
    expect(parseShared({ title: 'Recibo', text: '' }).description).toBe('Recibo');
    expect(parseShared({ url: 'https://exemplo.com/1' }).description).toBe('https://exemplo.com/1');
    expect(parseShared({ text: 'Recibo', url: 'https://exemplo.com/1' })).toMatchObject({
      description: 'Recibo',
      notes: 'Recibo https://exemplo.com/1',
    });
    expect(parseShared({})).toEqual({ description: '', amount_cents: null, notes: '' });
  });

  it('o estado de outra navegação não vira lançamento', () => {
    expect(sharedFrom(null)).toBeUndefined();
    expect(sharedFrom({ email: 'x' })).toBeUndefined();
  });
});
