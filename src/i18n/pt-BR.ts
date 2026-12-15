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
  auth: {
    signInTitle: 'Entrar',
    signUpTitle: 'Criar conta',
    comingSoon: 'Esta tela chega nas próximas issues.',
  },
  errors: {
    generic: 'Algo deu errado. Tente de novo.',
    notFound: 'Página não encontrada.',
    backToHome: 'Voltar para o início',
  },
  /** Mensagens dos erros da API (FE-002). `errorMessage()` procura o `issue`, depois o `code`. */
  apiErrors: {
    codes: {
      CYCLE_CLOSED: 'Este ciclo está fechado. Reabra o ciclo para editar.',
      DUPLICATE_NAME: 'Já existe um item com esse nome.',
      DUPLICATE_CODE: 'Já existe um item com esse código.',
      OPEN_CYCLE_EXISTS: 'Já existe um ciclo atual. Deseja fechá-lo e abrir este?',
      REFERENCE_MONTH_TAKEN: 'Já existe um ciclo para esse mês.',
      RATE_LIMITED: 'Muitas tentativas. Tente de novo em alguns minutos.',
      UNAUTHENTICATED: 'Sua sessão expirou. Entre novamente.',
      INTERNAL: 'Algo deu errado. Tente de novo.',
      TIMEOUT: 'Algo deu errado. Tente de novo.',
      NETWORK: 'Algo deu errado. Tente de novo.',
    },
    /** Motivos de `422 BUSINESS_RULE` (`details[0].issue`). Cada tela pode acrescentar os seus. */
    issues: {
      nothing_to_settle: 'Não há nada a acertar com essa pessoa.',
      use_reopen: 'Para voltar este ciclo a ficar aberto, use Reabrir.',
      account_has_transactions: 'Esta conta tem lançamentos. Arquive-a em vez de excluir.',
      account_has_active_installments: 'Esta conta tem parcelamentos em andamento.',
      account_has_active_recurring: 'Esta conta tem itens recorrentes ativos.',
      person_archived: 'Esta pessoa está arquivada.',
      income_cannot_be_split: 'Receitas não podem ser divididas.',
    },
    /** Erros por campo (`details[].field`), pelo `issue` da validação. */
    fields: {
      required: 'Campo obrigatório.',
      invalid: 'Valor inválido.',
    },
    /** Erros por campo cujo texto vem do `code` (o `issue` é só o nome da restrição). */
    fieldCodes: {
      DUPLICATE_NAME: 'Já existe um item com esse nome.',
      DUPLICATE_CODE: 'Já existe um item com esse código.',
      REFERENCE_MONTH_TAKEN: 'Já existe um ciclo para esse mês.',
      EMAIL_TAKEN: 'Este e-mail já tem conta.',
    },
    supportCode: 'Código: {requestId}',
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
