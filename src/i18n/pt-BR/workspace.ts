export const workspace = {
  /** Mais de um espaço (FE-140). */
  workspaces: {
    /** Botão do cabeçalho. */
    switcher: 'Espaço {name}. Trocar de espaço',
    list: 'Seus espaços',
    create: 'Criar espaço',
    manage: 'Gerenciar espaços',
    readOnly: 'Só leitura',
    archived: 'Arquivado',
    notFound: 'Você não tem acesso a este espaço.',
    unsaved: {
      title: 'Trocar de espaço sem salvar?',
      message: 'O que você preencheu nesta tela ainda não foi salvo e se perde na troca.',
      confirm: 'Trocar sem salvar',
      cancel: 'Continuar aqui',
    },
    lost: {
      title: 'Espaço indisponível',
      message: 'Você não tem mais acesso a {name}. Abrimos {fallback}.',
      unnamed: 'este espaço',
    },
    /** Para quem não é a pessoa "eu" do espaço (BE-183, FE-143). */
    pointOfView: {
      label: 'De quem são os números',
      body: 'Os números deste espaço são do ponto de vista de {name}: “você” e “minha parte” querem dizer {name}.',
      ok: 'Entendi',
    },
    archivedBanner: {
      title: 'Espaço arquivado',
      owner: 'Dá para consultar tudo, mas não para lançar nem mudar.',
      member: 'Dá para consultar tudo, mas não para lançar nem mudar. Só o dono pode restaurar.',
      restore: 'Restaurar espaço',
      restored: '{name} foi restaurado.',
    },
    elsewhere: {
      title: 'Este ciclo é de outro espaço',
      message: 'O ciclo {cycle} está em {name}. Você está em {current}.',
      open: 'Abrir em {name}',
    },
    settings: {
      title: 'Seus espaços',
      description:
        'Separe finanças que não se misturam, como as da casa e as de uma viagem. Cada espaço tem suas contas, ciclos e pessoas.',
      loadError: 'Não foi possível carregar os seus espaços.',
      current: 'Aberto agora',
      default: 'Padrão',
      open: 'Abrir',
      openNamed: 'Abrir {name}',
      more: 'Mais opções de {name}',
      makeDefault: 'Usar como padrão',
      madeDefault: '{name} abre primeiro nos aparelhos novos.',
      archive: 'Arquivar',
      restore: 'Restaurar',
      restoreNamed: 'Restaurar {name}',
      archiveTitle: 'Arquivar {name}?',
      archiveMessage:
        'O espaço sai da lista e vira só leitura para todos que participam dele. Os agentes de IA ligados a ele perdem o acesso. Nada é apagado, e você pode restaurar depois.',
      archivedToast: '{name} foi arquivado.',
      archivedAndMoved: '{name} foi arquivado. Você está em {fallback}.',
    },
    form: {
      title: 'Criar espaço',
      name: 'Nome do espaço',
      placeholder: 'Ex.: Viagem de julho',
      hint: 'Começa vazio, só com as categorias de sempre. Nada dos outros espaços passa para ele.',
      submit: 'Criar espaço',
      created: '{name} foi criado.',
    },
  },
} as const;
