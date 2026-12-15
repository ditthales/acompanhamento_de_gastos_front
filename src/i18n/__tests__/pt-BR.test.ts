import { describe, expect, it } from 'vitest';
import { t } from '../pt-BR';

describe('t', () => {
  it('lê o texto pela chave com ponto', () => {
    expect(t('app.name')).toBe('Acompanhamento de gastos');
    expect(t('errors.generic')).toBe('Algo deu errado. Tente de novo.');
  });
});
