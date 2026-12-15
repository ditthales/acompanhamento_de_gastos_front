/**
 * Todos os textos da interface. Nenhum componente escreve texto visível direto no JSX:
 * usa `t('chave')`. Uma tradução futura é outro objeto com a mesma forma.
 */
export const ptBR = {
  app: {
    name: 'Acompanhamento de gastos',
    loading: 'Carregando…',
  },
  home: {
    title: 'Em construção',
    description: 'As telas do app chegam nas próximas issues.',
  },
  errors: {
    generic: 'Algo deu errado. Tente de novo.',
    notFound: 'Página não encontrada.',
    backToHome: 'Voltar para o início',
  },
} as const;

type Messages = typeof ptBR;

/** Caminhos com ponto até as folhas de texto: `'app.name'`, `'errors.generic'`… */
type Leaves<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : Leaves<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

export type MessageKey = Leaves<Messages>;

export function t(key: MessageKey): string {
  let node: unknown = ptBR;
  for (const part of key.split('.')) {
    node = (node as Record<string, unknown>)[part];
  }
  return node as string;
}
