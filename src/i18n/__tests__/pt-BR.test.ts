import { describe, expect, it } from 'vitest';
import { ptBR, t } from '../pt-BR';

describe('t', () => {
  it('lê o texto pela chave com ponto', () => {
    expect(t('app.name')).toBe('Tudo Acertado');
    expect(t('errors.generic')).toBe('Algo deu errado. Tente de novo.');
  });
});

describe('t com variáveis', () => {
  it('troca os {nome} pelos valores e deixa os desconhecidos', () => {
    expect(t('components.personPicker.self', { name: 'Ana' })).toBe('Ana (eu)');
    expect(t('components.moneyInput.preview', {})).toBe('= {value}');
  });
});

describe('textos por módulo (FE-184)', () => {
  const name = (path: string) => path.split('/').at(-1)!.replace('.ts', '');
  const files = import.meta.glob<Record<string, object>>('../pt-BR/*.ts', { eager: true });
  const modules = new Set(
    Object.keys(import.meta.glob('../../features/*/**/*.{ts,tsx}')).map((p) => p.split('/')[3]),
  );

  it('cada arquivo tem o nome de um módulo de src/features, menos o common', () => {
    const names = Object.keys(files).map(name);
    expect(names).toContain('common');
    expect(names.filter((n) => n !== 'common' && !modules.has(n))).toEqual([]);
  });

  it('todos entram no ptBR, e nenhum assunto está em dois arquivos', () => {
    const topics = Object.values(files).flatMap((file) =>
      Object.values(file).flatMap((texts) => Object.keys(texts)),
    );
    expect(topics.sort()).toEqual(Object.keys(ptBR).sort());
  });
});
