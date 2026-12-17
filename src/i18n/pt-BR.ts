/**
 * Todos os textos da interface. Nenhum componente escreve texto visível direto no JSX:
 * usa `t('chave')`. Uma tradução futura é outro objeto com a mesma forma.
 */
export const ptBR = {
  app: {
    name: 'Acompanhamento de gastos',
    loading: 'Carregando…',
  },
  nav: {
    main: 'Menu principal',
    bottom: 'Menu',
    dashboard: 'Painel',
    transactions: 'Lançamentos',
    installments: 'Prestações',
    people: 'Pessoas',
    cycles: 'Ciclos',
    registers: 'Cadastros',
    settings: 'Configurações',
    more: 'Mais',
  },
  /** Menu do usuário no cabeçalho (FE-012). */
  userMenu: {
    label: 'Conta de {name}',
    settings: 'Configurações',
    signOut: 'Sair',
  },
  /** `/configuracoes` (FE-013 Perfil; FE-025 Espaço). */
  settings: {
    title: 'Configurações',
    profile: {
      title: 'Perfil',
      description:
        'Seu nome também é como você aparece nos gastos divididos, como a pessoa "eu" dos espaços que são seus.',
      asSelf: 'Nos gastos divididos:',
      name: 'Nome',
      email: 'E-mail',
      emailHint: 'O e-mail não pode ser trocado por enquanto.',
      timezone: 'Fuso horário',
      timezoneSearch: 'Busque por cidade, como Sao_Paulo',
      timezoneEmpty: 'Nenhum fuso com esse nome.',
      save: 'Salvar alterações',
      saved: 'Perfil salvo.',
      loadError: 'Não foi possível carregar o seu perfil.',
    },
    password: {
      title: 'Senha',
      description: 'Ao trocar a senha, as outras sessões são encerradas. Esta continua aberta.',
      current: 'Senha atual',
      new: 'Nova senha',
      newHint: 'De 10 a 128 caracteres.',
      confirm: 'Confirmar nova senha',
      show: 'Mostrar senha',
      submit: 'Trocar senha',
      changed: 'Senha alterada. As outras sessões foram encerradas.',
      wrongCurrent: 'Senha atual incorreta.',
    },
    sessions: {
      title: 'Sessões',
      description:
        'Encerra o acesso em todos os computadores e celulares, inclusive neste. Use se perdeu um aparelho ou entrou num computador que não é seu.',
      signOutAll: 'Sair de todos os dispositivos',
      confirmTitle: 'Sair de todos os dispositivos?',
      confirmMessage: 'Você vai precisar entrar de novo em todos os aparelhos, inclusive neste.',
      confirm: 'Sair de todos',
    },
  },
  cycles: {
    badge: {
      current: 'Atual',
      planned: 'Planejado',
      reopened: 'Reaberto',
      closed: 'Fechado',
    },
    selector: {
      label: 'Ciclo',
      previous: 'Ciclo anterior',
      next: 'Próximo ciclo',
      empty: 'Nenhum ciclo',
    },
    closedBanner: 'Ciclo fechado, somente leitura',
    reopen: {
      action: 'Reabrir',
      title: 'Reabrir ciclo?',
      body: 'O ciclo volta a aceitar edições. Feche de novo quando terminar.',
      confirm: 'Reabrir ciclo',
    },
    notFound: 'Ciclo não encontrado.',
    backToCycles: 'Ver todos os ciclos',
  },
  quickEntry: {
    action: 'Lançamento',
    label: 'Novo lançamento',
    title: 'Novo lançamento',
    comingSoon: 'O formulário de lançamento chega na próxima issue (FE-051).',
  },
  pages: {
    comingSoon: 'Esta tela chega nas próximas issues.',
    welcome: 'Bem-vindo',
    cycles: 'Ciclos',
    dashboard: 'Painel do ciclo',
    transactions: 'Lançamentos do ciclo',
    installments: 'Prestações',
    people: 'Pessoas',
    registers: 'Cadastros',
    settings: 'Configurações',
  },
  actions: {
    cancel: 'Cancelar',
    close: 'Fechar',
    retry: 'Tentar de novo',
    confirm: 'Confirmar',
    undo: 'Desfazer',
  },
  /** Componentes base (FE-006). */
  components: {
    loadError: 'Não foi possível carregar a lista.',
    moneyInput: {
      /** `= R$ 280,63`, o resultado da expressão enquanto digita. */
      preview: '= {value}',
      negative: 'Valor negativo não é permitido aqui.',
    },
    categoryPicker: {
      label: 'Categoria',
      placeholder: 'Código ou nome',
      empty: 'Nenhuma categoria encontrada.',
    },
    accountPicker: {
      label: 'Conta',
      placeholder: 'Escolha a conta',
      empty: 'Nenhuma conta cadastrada.',
      groups: {
        cards: 'Cartões',
        accounts: 'Contas',
        loans: 'Empréstimos',
        other: 'Outros',
      },
    },
    personPicker: {
      label: 'Pessoa',
      placeholder: 'Escolha a pessoa',
      empty: 'Nenhuma pessoa cadastrada.',
      self: '{name} (eu)',
    },
    toast: {
      success: 'Pronto',
      error: 'Não deu certo',
    },
    dataTable: {
      total: 'Total',
      empty: 'Nada por aqui ainda.',
    },
  },
  auth: {
    signInTitle: 'Entrar',
    signUpTitle: 'Criar conta',
    /** `/entrar` (FE-011). */
    signIn: {
      subtitle: 'Use o e-mail e a senha da sua conta.',
      email: 'E-mail',
      password: 'Senha',
      showPassword: 'Mostrar senha',
      submit: 'Entrar',
      invalidCredentials: 'E-mail ou senha incorretos.',
      rateLimited: 'Muitas tentativas. Tente de novo em alguns minutos.',
      retryIn: 'O botão Entrar volta a funcionar em {time}.',
      noAccount: 'Ainda não tem conta?',
      signUpLink: 'Criar conta',
    },
    /** `/cadastro` (FE-010). */
    signUp: {
      subtitle: 'Seu espaço já vem com as categorias padrão.',
      name: 'Nome',
      email: 'E-mail',
      password: 'Senha',
      passwordHint: 'De 10 a 128 caracteres.',
      confirm: 'Confirmar senha',
      showPassword: 'Mostrar senha',
      submit: 'Criar conta',
      hasAccount: 'Já tenho conta',
      emailTaken: 'Este e-mail já tem conta.',
      signInLink: 'Entrar',
      rateLimited: 'Muitas tentativas. Tente de novo em {seconds} s.',
    },
    /** `/bem-vindo` provisória, até o primeiro acesso (FE-014). */
    welcome: {
      body: 'Sua conta está pronta. O primeiro acesso guiado chega em breve.',
      goToCycles: 'Ir para os ciclos',
    },
  },
  errors: {
    generic: 'Algo deu errado. Tente de novo.',
    notFound: 'Página não encontrada.',
    backToHome: 'Voltar para o início',
  },
  /** Erros de leitura de valor e de expressão (`parseMoney`, `evalMoneyExpression`, FE-005). */
  money: {
    errors: {
      empty: 'Informe um valor.',
      syntax: 'Valor ou expressão inválida.',
      division_by_zero: 'Divisão por zero.',
      too_long: 'Expressão muito longa (máximo de 200 caracteres).',
    },
  },
  /**
   * Mensagens dos schemas Zod dos formulários (`schemas.ts` de cada feature). Os mesmos schemas validam
   * o corpo nos mocks da API (FE-007).
   */
  validation: {
    required: 'Campo obrigatório.',
    invalid: 'Valor inválido.',
    email: 'Informe um e-mail válido.',
    password: 'A senha precisa ter de 10 a 128 caracteres.',
    passwordConfirm: 'As senhas não são iguais.',
    passwordPair: 'Informe a senha atual e a nova senha.',
    name80: 'Use de 1 a 80 caracteres.',
    trimmed: 'Tire os espaços do começo e do fim.',
    timezone: 'Fuso horário inválido.',
    description: 'Use de 1 a 140 caracteres.',
    amount: 'Informe um valor diferente de zero.',
    integerCents: 'Valor em centavos precisa ser inteiro.',
    amountTooBig: 'Valor alto demais.',
    date: 'Data inválida.',
    notes: 'Notas muito longas.',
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
      not_closed: 'Este ciclo não está fechado.',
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

/** Texto da chave. `vars` troca os `{nome}` do texto: `t('x', { name: 'Ana' })`. */
export function t(key: MessageKey, vars?: Record<string, string | number>): string {
  let node: unknown = ptBR;
  for (const part of key.split('.')) {
    node = (node as Record<string, unknown>)[part];
  }
  const text = node as string;
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}
