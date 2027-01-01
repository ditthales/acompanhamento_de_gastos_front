export const recurring = {
  /** `/cadastros/recorrentes` (FE-024). */
  recurring: {
    title: 'Itens recorrentes',
    description:
      'O que se repete todo ciclo: salário, mesada, condomínio, assinaturas. Cada item vira um lançamento sozinho em cada ciclo novo, sem redigitar ao duplicar a aba.',
    new: 'Novo item',
    newTitle: 'Novo item recorrente',
    editTitle: 'Editar {name}',
    loadError: 'Não foi possível carregar os itens recorrentes.',
    created: '{name} cadastrado.',
    createdWithTransactions:
      '{name} cadastrado. {count} lançamento(s) criado(s) nos ciclos abertos ou planejados.',
    saved: '{name} salvo.',
    savedWithTransactions: '{name} salvo. {count} lançamento(s) pendente(s) atualizado(s).',
    sections: {
      income: 'Receitas',
      expense: 'Despesas',
    },
    perMonth: '{amount} por mês',
    sectionEmpty: {
      income: 'Nenhuma receita recorrente. Ex.: salário, mesada.',
      expense: 'Nenhuma despesa recorrente. Ex.: condomínio, aluguel, assinaturas.',
    },
    empty: {
      title: 'Nada se repete ainda',
      body: 'Cadastre o salário, a mesada, o condomínio e as assinaturas uma vez só. Cada ciclo novo já nasce com eles.',
    },
    day: 'Dia {day}',
    dayShort: 'dia',
    noDay: 'Sem dia',
    since: 'Desde {month}',
    range: '{start} a {end}',
    phase: {
      ended: 'Encerrado',
      upcoming: 'Começa em {month}',
    },
    paidBy: 'Pago por {name}',
    to: 'Para {name}',
    archiveTitle: 'Arquivar {name}?',
    archiveBody:
      'Os próximos ciclos deixam de receber este item. Os lançamentos já gerados continuam nos ciclos onde estão; apague-os por lá, se quiser. Dá para restaurar depois.',
    archived: '{name} foi para os arquivados. Os lançamentos já gerados continuam.',
    fields: {
      type: 'Tipo',
      types: { expense: 'Despesa', income: 'Receita' },
      description: 'Descrição',
      descriptionPlaceholder: {
        expense: 'Ex.: Condomínio',
        income: 'Ex.: Salário',
      },
      amount: 'Valor por ciclo',
      day: 'Dia',
      dayHint: {
        expense: 'Vencimento, de 1 a 31.',
        income: 'Dia em que cai, de 1 a 31.',
      },
      account: 'Conta',
      accountIncomeHint: 'Onde o dinheiro cai. Cartão de crédito não recebe receita.',
      category: 'Categoria',
      payer: 'Quem paga',
      payerHint: 'Ex.: Pai, para a mesada. O valor entra na conta dessa pessoa em cada ciclo.',
      beneficiary: 'Para quem',
      beneficiaryHint:
        'Opcional. Fora do cartão, o valor entra na conta dessa pessoa em cada ciclo.',
      startsOn: 'Começa em',
      endsOn: 'Termina em',
      endsOnHint: 'Opcional. Ex.: seguro de 12 meses.',
      applyToOpen: 'Lançar também no ciclo atual e nos planejados',
      applyToOpenHint:
        'Cria o lançamento agora nos ciclos abertos ou planejados dentro do período.',
      applyToPending: 'Atualizar também os lançamentos pendentes',
      applyToPendingHint:
        'Corrige os lançamentos deste item ainda pendentes em ciclos não fechados. Os já pagos não mudam. Desmarcado, a mudança vale só para os próximos ciclos.',
    },
    validation: {
      amount: 'Informe um valor maior que zero.',
      month: 'Informe o mês.',
      endsBeforeStart: 'O fim não pode ser antes do início.',
    },
    errors: {
      income_cannot_be_split: 'Receitas não podem ser divididas.',
      income_on_credit_card: 'Cartão de crédito não recebe receita. Escolha outra conta.',
      archived_reference: 'Este item aponta para um cadastro arquivado. Escolha outro.',
      category_scope_mismatch: 'Esta categoria não serve para este tipo.',
    },
  },
} as const;
