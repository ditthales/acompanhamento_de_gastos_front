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
    workspace: {
      title: 'Espaço',
      description:
        'O espaço guarda suas contas, ciclos e lançamentos. Hoje cada pessoa tem um; o nome vai servir para reconhecê-lo quando der para compartilhar.',
      name: 'Nome do espaço',
      currency: 'Moeda',
      currencyValue: 'Real brasileiro (BRL)',
      currencyHint: 'Outras moedas em breve.',
      save: 'Salvar nome',
      saved: 'Nome do espaço salvo.',
      loadError: 'Não foi possível carregar o espaço.',
      yourRole: 'Seu papel aqui:',
      roles: { owner: 'Dono', editor: 'Editor', viewer: 'Leitor' },
      ownerOnly: 'Só o dono do espaço pode mudar o nome.',
      forbidden:
        'Você não tem mais permissão para mudar o nome deste espaço. Só o dono pode fazer isso.',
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
  /** Padrão das telas de cadastro (FE-020 a FE-024). */
  registry: {
    nav: 'Cadastros',
    tabs: {
      accounts: 'Contas e cartões',
      categories: 'Categorias',
      splitRules: 'Divisão',
      recurring: 'Recorrentes',
    },
    search: 'Buscar',
    showArchived: 'Mostrar arquivados',
    archived: 'Arquivado',
    archive: 'Arquivar',
    restore: 'Restaurar',
    restored: '{name} voltou para a lista.',
    archivedToast: '{name} foi para os arquivados.',
    edit: 'Editar {name}',
    archiveItem: 'Arquivar {name}',
    restoreItem: 'Restaurar {name}',
    archiveTitle: 'Arquivar {name}?',
    archiveBody:
      'Some das listas e dos seletores, mas o histórico continua: lançamentos antigos seguem apontando para ele. Dá para restaurar depois.',
    noResults: 'Nada encontrado para "{query}".',
    readOnly: 'Você pode ver os cadastros, mas não editar.',
    save: 'Salvar',
    saving: 'Salvando…',
  },
  /** `/cadastros/contas` (FE-020). */
  accounts: {
    title: 'Contas e cartões',
    description:
      'Os cartões, contas e credores que eram os blocos da planilha. A ordem aqui é a dos blocos na tela de lançamentos.',
    new: 'Nova conta',
    newTitle: 'Nova conta',
    editTitle: 'Editar {name}',
    created: '{name} criada.',
    saved: '{name} salva.',
    loadError: 'Não foi possível carregar as contas.',
    empty: {
      title: 'Nenhuma conta ainda',
      body: 'Cadastre os cartões e contas que você usa. Cada cartão ganha uma fatura por ciclo.',
    },
    groups: {
      cards: 'Cartões de crédito',
      accounts: 'Contas',
      loans: 'Empréstimos',
      other: 'Outros',
    },
    kinds: {
      credit_card: 'Cartão de crédito',
      checking: 'Conta corrente',
      cash: 'Dinheiro',
      loan: 'Empréstimo',
      other: 'Outro',
    },
    cardDays: 'Fecha dia {closing}, vence dia {due}',
    dueOnly: 'Vence dia {due}',
    limitLabel: 'Limite',
    fields: {
      name: 'Nome',
      kind: 'Tipo',
      institution: 'Instituição',
      institutionHint: 'Banco ou loja que emite. Opcional.',
      closingDay: 'Dia de fechamento',
      closingDayHint:
        'Opcional, mas sem ele compras feitas depois do fechamento não vão sozinhas para a fatura seguinte.',
      dueDay: 'Dia de vencimento',
      dueDayLoanHint: 'Dia em que vencem as parcelas do empréstimo.',
      limit: 'Limite',
      color: 'Cor',
      colorHint: 'Escolha na paleta ou digite #RRGGBB.',
    },
    order: {
      handle: 'Mover {name}',
      searching: 'Limpe a busca para reordenar.',
      saved: 'Ordem salva.',
      error: 'Não foi possível salvar a nova ordem. A lista voltou como estava.',
      instructions:
        'Para mover, aperte espaço, use as setas para cima e para baixo e aperte espaço de novo para soltar. Esc cancela.',
      picked: '{name} selecionada. Posição {position} de {total}.',
      moved: '{name} na posição {position} de {total}.',
      dropped: '{name} solta na posição {position} de {total}.',
      cancelled: 'Movimento cancelado. {name} voltou ao lugar.',
    },
    kindChangeBlocked:
      'Esta conta já tem lançamentos, então não pode virar cartão nem deixar de ser cartão. Crie uma conta nova e arquive esta.',
    blocked: {
      title: 'Não dá para arquivar {name}',
      body: 'Ainda há coisas futuras que dependem desta conta. Termine, cancele ou troque a conta delas e tente de novo.',
      plans: 'Parcelamentos em andamento',
      recurring: 'Itens recorrentes ativos',
      unknownPlan: 'Parcelamento {id}',
      unknownRecurring: 'Item recorrente {id}',
      loading: 'Buscando os nomes…',
    },
  },
  /** `/cadastros/categorias` (FE-021). */
  categories: {
    title: 'Categorias',
    description:
      'Os códigos de Tipo da planilha (CF, MC, T…) e suas cores. O código é o que você digita para lançar rápido.',
    new: 'Nova categoria',
    newTitle: 'Nova categoria',
    editTitle: 'Editar {name}',
    created: '{name} criada.',
    saved: '{name} salva.',
    loadError: 'Não foi possível carregar as categorias.',
    empty: {
      title: 'Nenhuma categoria ainda',
      body: 'Crie as categorias que você usa nos lançamentos, cada uma com um código curto e uma cor.',
    },
    scopes: {
      expense: 'Despesa',
      income: 'Receita',
      both: 'Despesa e receita',
    },
    scopeShort: {
      expense: 'Despesa',
      income: 'Receita',
      both: 'Ambos',
    },
    childrenOne: '1 subcategoria',
    childrenMany: '{count} subcategorias',
    subcategoriesOf: 'Subcategorias de {name}',
    archiveWithChildrenOne:
      'A subcategoria {names} também vai para os arquivados. Lançamentos antigos continuam com elas e os gráficos de ciclos passados seguem mostrando. Dá para restaurar depois, uma por uma.',
    archiveWithChildrenMany:
      'As {count} subcategorias ({names}) também vão para os arquivados. Lançamentos antigos continuam com elas e os gráficos de ciclos passados seguem mostrando. Dá para restaurar depois, uma por uma.',
    preview: 'Prévia',
    previewHint: 'Assim ela aparece nos lançamentos e nos gráficos.',
    previewName: 'Nome da categoria',
    fields: {
      name: 'Nome',
      code: 'Código',
      codeHint: 'Até 8 letras ou números, como na planilha. Opcional.',
      scope: 'Usada em',
      parent: 'Categoria-pai',
      parentNone: 'Nenhuma (categoria principal)',
      parentHint: 'Só categorias principais podem ser pai: são dois níveis.',
      parentLocked: 'Esta categoria tem subcategorias, então não pode virar subcategoria.',
      inheritColor: 'Usar a cor de {name}',
      color: 'Cor',
      colorHint: 'Escolha na paleta ou digite #RRGGBB. Sem cor, fica cinza.',
    },
    errors: {
      DUPLICATE_CODE: 'Já existe uma categoria ativa com esse código.',
      max_depth: 'Escolha uma categoria principal: subcategoria não pode ter subcategorias.',
      scope_in_use:
        'Já há lançamentos do outro tipo nesta categoria. Use "Despesa e receita" ou crie uma categoria nova.',
      archived_reference: 'A categoria-pai está arquivada. Restaure a categoria-pai primeiro.',
    },
  },
  /** `/pessoas` (FE-022). */
  people: {
    title: 'Pessoas',
    description:
      'Com quem o dinheiro é dividido ou trocado, e quanto cada um deve somando todos os ciclos. Era o que ficava espalhado nos blocos de receitas da planilha.',
    listLabel: 'Pessoas',
    new: 'Nova pessoa',
    newTitle: 'Nova pessoa',
    editTitle: 'Editar {name}',
    created: '{name} cadastrada.',
    saved: '{name} salva.',
    loadError: 'Não foi possível carregar as pessoas.',
    you: 'Você',
    youHint: 'É você nos lançamentos e nas divisões. Não pode ser arquivada.',
    empty: {
      title: 'Só você por aqui',
      body: 'Cadastre quem divide gastos com você ou pega dinheiro emprestado: parceira, mãe, pai, um amigo.',
    },
    balance: {
      owes_me: 'Te deve',
      i_owe: 'Você deve',
      settled: 'Em dia',
    },
    fields: {
      name: 'Nome',
      notes: 'Notas',
      notesHint: 'Ex.: reembolsa até o dia 10. Até 500 caracteres.',
    },
    archive: {
      checking: 'Verificando {name}…',
      owesMe: '{name} ainda deve {amount}. Arquivar mesmo assim?',
      iOwe: 'Você ainda deve {amount} a {name}. Arquivar mesmo assim?',
      balanceNote:
        'O saldo continua no histórico dos ciclos, e dá para restaurar {name} depois para registrar o acerto.',
      body: '{name} some das listas e dos seletores, mas os lançamentos e acertos antigos continuam. Dá para restaurar depois.',
    },
    blocked: {
      title: 'Não dá para arquivar {name} ainda',
      body: '{name} participa destas regras de divisão ativas. Edite ou arquive a regra antes.',
      loading: 'Buscando os nomes…',
      unknownRule: 'Regra {id}',
    },
    errors: {
      DUPLICATE_NAME: 'Já existe uma pessoa ativa com esse nome.',
      restoreDuplicate:
        'Já existe outra pessoa ativa chamada {name}. Renomeie uma delas antes de restaurar.',
      self_person: 'Você não pode arquivar a si mesmo.',
      used_in_split_rule: 'Esta pessoa participa de uma regra de divisão ativa.',
    },
  },
  /** `/cadastros/divisao` (FE-023). */
  splitRules: {
    title: 'Regras de divisão',
    description:
      'Como cada gasto dividido se reparte entre você e os outros. Era a aba divisão da planilha, agora com quantas regras precisar.',
    listLabel: 'Regras de divisão',
    new: 'Nova regra',
    newTitle: 'Nova regra de divisão',
    editTitle: 'Editar {name}',
    created: '{name} criada.',
    saved: '{name} salva.',
    reapplied: '{count} lançamentos atualizados.',
    reappliedOne: '1 lançamento atualizado.',
    loadError: 'Não foi possível carregar as regras.',
    you: 'você',
    selfSuffix: '(você)',
    methods: {
      income_proportional: 'Proporcional à renda',
      percent: 'Percentual',
      equal: 'Igual',
    },
    methodHints: {
      income_proportional: 'Cada um paga na proporção da renda: quem ganha mais paga mais.',
      percent: 'Você define a % de cada um. A soma precisa dar 100%.',
      equal: 'Todos pagam a mesma parte.',
    },
    ratioLabel: '{name}: {percent}',
    ribbonLabel: 'Divisão de {name}',
    archiveBody:
      'Some da lista e do seletor "como dividir", mas os lançamentos antigos continuam com as partes que já tinham. Dá para restaurar depois.',
    empty: {
      title: 'Nenhuma regra ainda',
      body: 'Crie uma regra como "Casal proporcional à renda" ou "100% Mãe" para dividir gastos nos lançamentos.',
    },
    fields: {
      name: 'Nome',
      nameHint: 'Como aparece na hora de escolher como dividir um lançamento.',
      method: 'Método',
      participants: 'Participantes',
      income: 'Renda de {name}',
      percent: '% de {name}',
      equalShare: 'parte igual',
      addPerson: 'Adicionar pessoa',
      addPersonPlaceholder: 'Escolha uma pessoa',
      noMorePeople: 'Todas as pessoas já estão na regra.',
      remove: 'Tirar {name} da regra',
      percentTotal: 'Total: {value}',
    },
    preview: {
      title: 'Pré-visualização',
      sentence: 'Num gasto de {amount}: {parts}',
      lead: 'Num gasto de {amount}, cada um paga:',
      server: 'Valores calculados pelo servidor para a regra salva.',
      local: 'Calculado aqui com o mesmo arredondamento do servidor.',
      incomplete:
        'Preencha o valor de cada participante (no Percentual, somando 100%) para ver a divisão.',
    },
    edit: {
      usage:
        'Esta regra é usada em {usage}. As próximas parcelas e repetições já saem com a divisão nova.',
      reapply: 'Atualizar também os lançamentos do ciclo atual, dos planejados e dos reabertos',
      reapplyHint:
        'Sem marcar, a divisão nova vale só para lançamentos novos. Ciclos fechados nunca mudam.',
    },
    usage: {
      plansOne: '1 parcelamento',
      plans: '{count} parcelamentos',
      recurringOne: '1 recorrente',
      recurring: '{count} recorrentes',
      and: ' e ',
    },
    blocked: {
      title: 'Não dá para arquivar {name} ainda',
      body: 'Esta regra é usada por parcelamentos ou recorrentes ativos. Troque a regra deles ou encerre-os antes.',
      plans: 'Parcelamentos',
      recurring: 'Recorrentes',
      loading: 'Buscando os nomes…',
      unknownPlan: 'Parcelamento {id}',
      unknownRecurring: 'Recorrente {id}',
    },
    validation: {
      percentMissing: 'Faltam {value} para fechar 100%.',
      percentOver: 'Sobram {value}: a soma passa de 100%.',
      percentRequired: 'Informe a %.',
      incomeRequired: 'Informe a renda.',
      incomeZero: 'A soma das rendas precisa ser maior que zero.',
      minParticipants: 'Este método precisa de ao menos 2 participantes.',
      selfRequired:
        'Você precisa participar desta regra. Só no método Percentual dá para ficar de fora.',
      empty: 'Adicione ao menos um participante.',
      maxParticipants: 'Use até 10 participantes.',
    },
    errors: {
      self_required: 'Você precisa participar desta regra.',
      percent_sum: 'Os percentuais precisam somar 100%.',
      percent_missing: 'Informe a %.',
      income_missing: 'Informe a renda.',
      income_zero: 'A soma das rendas precisa ser maior que zero.',
      min_participants: 'Este método precisa de ao menos 2 participantes.',
      person_archived: 'Esta pessoa está arquivada.',
      rule_in_use: 'Esta regra é usada por parcelamentos ou recorrentes ativos.',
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
      titleNamed: 'Reabrir {label}?',
      body: 'O ciclo volta a aceitar edições. Feche de novo quando terminar.',
      confirm: 'Reabrir ciclo',
      done: '{label} foi reaberto.',
    },
    /** Tornar atual e fechar (FE-032). */
    status: {
      menu: 'Mais ações de {label}',
      makeCurrent: {
        action: 'Tornar atual',
        title: 'Tornar {label} o ciclo atual?',
        closesCurrent: 'O ciclo atual {current} será fechado.',
        body: '{label} passa a ser o ciclo atual.',
        confirm: 'Tornar atual',
        done: '{label} agora é o ciclo atual.',
      },
      close: {
        action: 'Fechar ciclo',
        actionAgain: 'Fechar de novo',
        title: 'Fechar {label}?',
        checking: 'Conferindo o que ainda está pendente…',
        body: 'O ciclo fica somente leitura. Dá para reabrir depois, se precisar corrigir algo.',
        pendingIntro: 'Ainda há itens pendentes neste ciclo:',
        pendingExpense: '{label} {amount} ainda não está pago',
        pendingIncome: '{label} {amount} ainda não foi recebido',
        pendingOutro: 'Fechar assim mesmo? O ciclo fica somente leitura e dá para reabrir depois.',
        confirm: 'Fechar ciclo',
        confirmAnyway: 'Fechar assim mesmo',
        done: '{label} foi fechado.',
      },
    },
    notFound: 'Ciclo não encontrado.',
    backToCycles: 'Ver todos os ciclos',
    /** Lista de ciclos (FE-030). */
    list: {
      title: 'Ciclos',
      description:
        'Cada ciclo é uma aba da planilha: um mês de gastos e receitas, nas datas que você escolheu.',
      tableLabel: 'Ciclos',
      columns: {
        label: 'Ciclo',
        period: 'Período',
        status: 'Situação',
        balance: 'Saldo projetado',
        actions: 'Ações',
      },
      period: '{start} – {end}',
      balanceLoading: 'Carregando saldo de {label}',
      balanceError: 'Indisponível',
      open: 'Abrir painel',
      openLabel: 'Abrir o painel de {label}',
      edit: 'Editar',
      editLabel: 'Editar {label}',
      loadMore: 'Carregar mais',
      loadError: 'Não foi possível carregar os ciclos.',
      empty: {
        title: 'Nenhum ciclo ainda',
        body: 'Crie o primeiro ciclo para começar a lançar gastos e receitas.',
      },
      outsideRange: {
        one: '1 lançamento ficou fora do novo período de {label}. Ele continua no ciclo; mude a data dele se quiser.',
        other:
          '{count} lançamentos ficaram fora do novo período de {label}. Eles continuam no ciclo; mude a data deles se quiser.',
        link: 'Ver lançamentos',
      },
    },
    /** Diálogo "Editar ciclo" (FE-030). */
    edit: {
      title: 'Editar {label}',
      label: 'Nome',
      labelHint: 'Como a aba da planilha, por exemplo dez-26-jan-27.',
      start: 'Início',
      end: 'Fim',
      datesLocked: 'Ciclo fechado: as datas não mudam. Reabra o ciclo para corrigi-las.',
      notes: 'Notas',
      save: 'Salvar',
      saved: 'Ciclo {label} salvo.',
      errors: {
        CYCLE_OVERLAP: 'Esse período se sobrepõe a outro ciclo.',
        CYCLE_CLOSED: 'O ciclo foi fechado: só o nome e as notas podem mudar.',
      },
    },
    /** Diálogo "Novo ciclo" (FE-031). */
    create: {
      action: 'Novo ciclo',
      title: 'Novo ciclo',
      month: 'Mês de referência',
      monthHint: 'O mês em que o ciclo começa. Cada mês tem um ciclo só.',
      start: 'Início',
      end: 'Fim',
      label: 'Nome',
      labelHint: 'Calculado pelas datas, como as abas da planilha. Pode mudar.',
      makeCurrent: 'Tornar este o ciclo atual',
      makeCurrentHint: 'Sem marcar, o ciclo nasce planejado e você o torna atual quando quiser.',
      closesCurrent: '{label} será fechado.',
      explain: {
        one: 'O ciclo já nasce com a fatura de 1 cartão, os recorrentes do mês e as parcelas que caem nele.',
        other:
          'O ciclo já nasce com as faturas de {count} cartões, os recorrentes do mês e as parcelas que caem nele.',
        none: 'O ciclo já nasce com os recorrentes do mês e as parcelas que caem nele.',
      },
      submit: 'Criar ciclo',
      created: 'Ciclo {label} criado: {recurring} recorrentes e {installments} parcelas.',
      openExists: 'Já existe um ciclo atual. Feche-o para tornar este o atual.',
      closeAndOpen: 'Fechar o atual e abrir este',
      errors: {
        CYCLE_OVERLAP: 'Esse período se sobrepõe a outro ciclo.',
        REFERENCE_MONTH_TAKEN: 'Já existe um ciclo para esse mês.',
      },
    },
    validation: {
      month: 'Escolha o mês.',
      label: 'Use de 1 a 40 caracteres.',
      endBeforeStart: 'O fim não pode ser antes do início.',
    },
  },
  /** Painel do ciclo (FE-040 a FE-043). */
  dashboard: {
    period: '{start} – {end}',
    summary: {
      title: 'Resumo do mês',
      income: 'A receber',
      expense: 'A pagar',
      balance: 'Saldo projetado',
      minus: 'menos',
      equals: 'igual a',
      balanceNegative: 'Saldo projetado negativo: {value}',
      totals: 'Total do ciclo: receitas {income} · despesas {expense}',
      progress: '{paid} de {total} itens pagos',
      progressLabel: 'Itens pagos',
      empty: 'Nada lançado neste ciclo ainda.',
      loadError: 'Não foi possível carregar o resumo.',
    },
    checklist: {
      title: 'Checklist',
      pendingOnly: 'Só pendentes',
      expenses: 'Despesas',
      incomes: 'Receitas',
      pendingExpenses: 'Falta pagar {value}',
      pendingIncomes: 'Falta receber {value}',
      emptyExpenses: 'Nenhuma despesa a pagar.',
      emptyIncomes: 'Nenhuma receita a receber.',
      allDone: 'Tudo pago por aqui.',
      markPaid: 'Marcar {label} como pago',
      markReceived: 'Marcar {label} como recebido',
      overdue: 'vencido',
      due: 'vence {date}',
      dueOverdue: 'venceu {date}',
      receivableDetail: '{owed} em partes − {settled} já pagos',
      receivableHint: 'O acerto com a pessoa chega junto com a tela de acertos.',
      paidOther: 'Pago: {value}',
      payOther: 'Pagar outro valor',
      payOtherLabel: 'Pagar outro valor da fatura {label}',
      paid: '{label} pago',
      received: '{label} recebido',
      unpaid: '{label} voltou a pendente',
      loadError: 'Não foi possível carregar o checklist.',
      settleDialog: {
        title: 'Pagar a fatura {label}',
        body: 'A fatura soma {value}. Informe quanto foi pago de fato.',
        amount: 'Valor pago',
        confirm: 'Marcar como paga',
      },
    },
    categories: {
      title: 'Gastos por categoria',
      share: 'Valor',
      shareTotal: 'Total',
      shareMine: 'Só meu',
      groupBy: 'Agrupamento',
      groupCategory: 'Categoria',
      groupParent: 'Agrupar subcategorias',
      chart: 'Gráfico',
      chartPie: 'Pizza',
      chartBars: 'Barras',
      pieLabel: 'Pizza dos gastos por categoria. Os valores estão na tabela ao lado.',
      barsLabel: 'Barras dos gastos por categoria. Os valores estão na tabela ao lado.',
      category: 'Categoria',
      amount: 'Valor',
      percent: '%',
      total: 'Total',
      positiveBalance: 'Saldo positivo',
      positiveBalanceHint: 'O que sobra do saldo projetado. Fica na pizza, fora do total.',
      open: 'Ver lançamentos de {name}',
      empty: 'Nenhuma despesa neste ciclo',
      emptyHint: 'Os gastos aparecem aqui por categoria assim que forem lançados.',
      loadError: 'Não foi possível carregar os gastos por categoria.',
    },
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
    categories: 'Categorias',
    splitRules: 'Regras de divisão',
    recurring: 'Itens recorrentes',
  },
  actions: {
    cancel: 'Cancelar',
    close: 'Fechar',
    retry: 'Tentar de novo',
    confirm: 'Confirmar',
    undo: 'Desfazer',
    clear: 'Limpar',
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
    accountName: 'Use de 1 a 60 caracteres.',
    institution: 'Use até 80 caracteres.',
    day: 'Use um dia de 1 a 31.',
    dueDayCard: 'Cartão precisa do dia de vencimento.',
    color: 'Use uma cor no formato #RRGGBB.',
    categoryName: 'Use de 1 a 40 caracteres.',
    categoryCode: 'Use de 1 a 8 letras ou números, sem espaços nem acentos.',
    personName: 'Use de 1 a 60 caracteres.',
    notes500: 'Use até 500 caracteres.',
    ruleName: 'Use de 1 a 60 caracteres.',
    percent: 'Use de 0 a 100.',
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
      account_has_transactions:
        'Esta conta já tem lançamentos, então não pode virar cartão nem deixar de ser cartão. Crie uma conta nova e arquive esta.',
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
