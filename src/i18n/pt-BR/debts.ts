export const debts = {
  /** `/o-que-devo` (FE-143): lido por quem deve. {owner} é com quem é a conta. */
  debts: {
    title: 'O que devo',
    with: 'Sua conta com {owner}',
    workspace: 'Espaço “{workspace}”',
    backTo: 'Voltar para o que devo',
    total: {
      iOwe: 'Você deve',
      // Espaço que não quebra: "a" sozinho no fim da linha confunde.
      to: 'a\u00a0{owner}',
      owesMe: '{owner} te deve',
      settled: 'Tudo em dia',
    },
    readOnly: 'Só {owner} registra pagamentos. Se você pagou e não aparece aqui, avise.',
    loadError: 'Não foi possível carregar a sua conta.',
    cyclesLabel: 'Sua conta por ciclo',
    inCycle: '{amount} em {cycle}',
    cycle: {
      owed: 'Sua parte',
      paid: 'Você pagou',
      i_owe: 'Você deve',
      owes_me: '{owner} te deve',
      settled: 'Em dia',
      transferred: 'Saldo',
      error: 'Não foi possível carregar os itens do ciclo.',
    },
    items: {
      iPay: 'Você paga a {owner}',
      theyPay: '{owner} paga a você',
      payments: 'Pagamentos',
      total: 'Total',
      share: 'Sua parte',
      paidByMe: 'Parte de quem dividiu com você',
      paid: 'Já pago',
      iPaid: 'Você pagou a {owner}',
      theyPaid: '{owner} pagou a você',
      installment: '{number} de {total}',
    },
    lines: {
      title: 'Como chega nesse valor',
      owed: 'Sua parte neste ciclo',
      owedToMe: 'Parte de {owner} no que você pagou',
      paid: 'Você já pagou',
      received: '{owner} já pagou a você',
      carried_out: 'Passou para {cycle}',
      i_owe: 'Você deve a {owner}',
      owes_me: '{owner} te deve',
      settled: 'Tudo em dia',
    },
    /** Pré-pagos que a dona da conta mostra (FE-167). */
    prepaid: {
      title: 'Cartões compartilhados com você',
      description: 'Só para acompanhar. Não faz parte do que você deve.',
      loadError: 'Não foi possível carregar os cartões compartilhados com você.',
    },
    emptyCycles: {
      title: 'Nada dividido ainda',
      body: 'Quando {owner} lançar algo com a sua parte, aparece aqui.',
    },
    none: {
      title: 'Nenhuma conta para mostrar',
      body: 'Quem convidou você pode ter tirado o acesso ou arquivado o espaço. Se for engano, peça outro convite.',
      home: 'Ir para o início',
    },
    /** O espaço próprio, escondido enquanto está vazio (D-039). */
    start: {
      title: 'Quer organizar os seus gastos também?',
      body: 'Você já tem um espaço só seu, vazio. Ninguém mais o vê.',
      action: 'Organizar meus gastos',
    },
  },
} as const;
