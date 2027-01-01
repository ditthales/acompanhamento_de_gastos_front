export const categories = {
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
} as const;
