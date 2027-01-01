export const settings = {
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
      verified: 'E-mail confirmado.',
      unverified: 'E-mail não confirmado.',
      resend: 'Reenviar o link',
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
        'O espaço guarda contas, ciclos e lançamentos, separados dos outros espaços. O nome aparece no topo da tela de quem tem mais de um.',
      name: 'Nome do espaço',
      currency: 'Moeda',
      currencyValue: 'Real brasileiro (BRL)',
      currencyHint: 'Outras moedas em breve.',
      save: 'Salvar nome',
      saved: 'Nome do espaço salvo.',
      loadError: 'Não foi possível carregar o espaço.',
      yourRole: 'Seu acesso aqui:',
      /** As mesmas palavras do convite (FE-141). */
      roles: { owner: 'Dono', editor: 'Ver e lançar', viewer: 'Só ver' },
      ownerOnly: 'Só o dono do espaço pode mudar o nome.',
      forbidden:
        'Você não tem mais permissão para mudar o nome deste espaço. Só o dono pode fazer isso.',
      archivedName: 'Restaure o espaço para mudar o nome.',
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
    /** FE-114. */
    export: {
      title: 'Seus dados',
      description: 'Baixe uma cópia do que está neste espaço. Senhas e e-mails não vão no arquivo.',
      csv: 'Planilha (CSV)',
      csvHint: 'Só os lançamentos, para abrir no Excel ou no Google Sheets.',
      json: 'Tudo (JSON)',
      jsonHint:
        'Todos os registros, com arquivados e excluídos, para guardar ou levar a outro sistema.',
      progress: 'Baixando…',
      saved: 'Pronto: {name}',
      /** No celular, falta escolher para onde vai. */
      ready: '{name} está pronto para salvar ou enviar.',
      share: 'Salvar ou enviar',
      failed: 'O download não terminou',
      rateLimited: 'O limite é de 5 downloads por hora.',
    },
    delete: {
      title: 'Excluir a conta',
      description: 'Encerra a sua conta e apaga os espaços em que só você é dono.',
      action: 'Excluir minha conta',
      confirmTitle: 'Excluir a conta?',
      now: 'Agora, você sai de todos os aparelhos e não consegue mais entrar.',
      later:
        'Em 30 dias, os dados são apagados de vez. Até lá, quem administra o app consegue desfazer.',
      exportFirst: 'Se quiser guardar os dados, baixe antes:',
      password: 'Sua senha',
      wrongPassword: 'Senha incorreta.',
      lastOwner:
        'Outras pessoas usam um espaço em que só você é dono: {names}. Passe a posse a alguém antes de excluir a conta.',
      rateLimited: 'Muitas tentativas de senha.',
    },
    deleted: {
      title: 'Conta excluída',
      until:
        'Os dados são apagados de vez depois de {date}. Se mudar de ideia até lá, peça a restauração a quem administra o app.',
      signIn: 'Ir para a tela de entrada',
    },
  },
} as const;
