export const budgets = {
  /** `/cadastros/orcamentos` (FE-090). */
  budgets: {
    title: 'Orçamentos',
    description:
      'Quanto você quer gastar em cada ciclo, no geral e por categoria. O limite entra inteiro nas despesas do ciclo; se o gasto passar dele, conta o gasto.',
    readOnly: 'Você pode ver os orçamentos, mas não editar.',
    scope: 'O limite vale para',
    everyCycle: 'Todos os ciclos',
    onlyCycle: 'Só {cycle}',
    spentHint: 'Gastos de {cycle}, só a sua parte.',
    closedHint: 'Este ciclo está fechado: os limites dele não mudam mais.',
    showAll: 'Mostrar todas as categorias',
    add: 'Adicionar categoria',
    addPlaceholder: 'Código ou nome',
    subcategoriesOf: 'Subcategorias de {name}',
    spent: 'Gastou {value}',
    inputLabel: 'Limite de {name}',
    noLimit: 'Sem limite',
    limitValue: 'Limite de {value}',
    defaultValue: 'Padrão: {value}',
    onlyThisCycle: 'Só neste ciclo',
    cycleException: '{value} só em {cycle}',
    useDefault: 'Voltar ao padrão de {value}',
    useDefaultLabel: 'Voltar {name} ao padrão de {value}',
    saved: 'Limite de {name} salvo.',
    removed: '{name} ficou sem limite próprio.',
    saveError: 'O limite de {name} não foi salvo. {reason}',
    separate:
      'O limite de {name} já conta as subcategorias, e cada limite é conferido separadamente.',
    exceeds: 'Os das subcategorias somam {children}, mais que os {parent} de {name}.',
    loadError: 'Não foi possível carregar os orçamentos.',
    /** O orçamento sem categoria (FE-180, D-057 do backend). */
    general: {
      name: 'Gastos gerais',
      hint: 'Soma os gastos do ciclo que não têm orçamento próprio. Recorrentes e parcelas não entram.',
    },
    empty: {
      title: 'Nenhum limite ainda',
      categoriesTitle: 'Nenhuma categoria com limite',
      closedTitle: 'Este ciclo fechou sem limites',
      closedBody: 'Os limites que valem agora estão em "Todos os ciclos".',
      body: 'Escolha uma categoria e diga quanto quer gastar nela por ciclo. O valor já entra nas despesas do ciclo, e o painel avisa quando o gasto chegar perto.',
      viewer: 'Quando alguém definir limites neste espaço, eles aparecem aqui.',
      suggestions: 'Onde você mais gastou em {cycle}',
      suggestion: 'Definir limite para {name}, gasto de {value}',
    },
  },
} as const;
