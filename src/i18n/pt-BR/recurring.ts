export const recurring = {
  /** `/cadastros/recorrentes` (FE-024). */
  recurring: {
    title: 'Itens recorrentes',
    description:
      'O que se repete: salário, mesada, condomínio, assinaturas. Os mensais viram um lançamento em cada ciclo; os outros, no ciclo em que renovam.',
    new: 'Novo item',
    newTitle: 'Novo item recorrente',
    editTitle: 'Editar {name}',
    loadError: 'Não foi possível carregar os itens recorrentes.',
    created: '{name} cadastrado.',
    createdWithTransactions:
      '{name} cadastrado. {count} lançamento(s) criado(s) nos ciclos abertos ou planejados.',
    saved: '{name} salvo.',
    savedWithTransactions: '{name} salvo. {count} lançamento(s) pendente(s) atualizado(s).',
    savedWithRenewals:
      '{name} salvo. As próximas renovações foram refeitas no ciclo atual e nos planejados.',
    sections: {
      income: 'Receitas',
      expense: 'Despesas',
    },
    perMonth: '{amount} por mês',
    nonMonthly: 'mais {amount} por mês, em média, do que não é mensal',
    /** De quanto em quanto tempo se repete (FE-188). */
    interval: {
      one: { day: 'Todo dia', week: 'Toda semana', month: 'Todo mês', year: 'Todo ano' },
      many: {
        day: 'A cada {count} dias',
        week: 'A cada {count} semanas',
        month: 'A cada {count} meses',
        year: 'A cada {count} anos',
      },
    },
    next: 'Próxima: {date}',
    renews: {
      today: 'Renova hoje',
      tomorrow: 'Renova amanhã',
      days: 'Renova em {count} dias',
    },
    until: 'Até {month}',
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
      amountEach: 'Valor de cada vez',
      repeat: 'Repete',
      repeats: {
        monthly: 'Todo mês',
        quarterly: 'A cada 3 meses',
        semiannual: 'A cada 6 meses',
        annual: 'Todo ano',
        custom: 'Personalizado',
      },
      every: 'A cada',
      unit: 'Período',
      units: { day: 'dias', week: 'semanas', month: 'meses', year: 'anos' },
      nextOn: { expense: 'Próxima renovação', income: 'Próximo recebimento' },
      nextOnHint: 'As outras são contadas desta data.',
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
      every: 'Use um número de 1 a 999.',
      nextOn: 'Informe a data.',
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
