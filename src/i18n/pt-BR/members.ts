export const members = {
  /** `/configuracoes/membros` (FE-141). */
  members: {
    title: 'Membros',
    settingsDescription: 'Convide alguém para este espaço e escolha o que a pessoa vê.',
    settingsLink: 'Ver membros e convites',
    back: 'Configurações',
    intro: 'Quem tem acesso a {name} e o que cada um vê.',
    loadError: 'Não foi possível carregar os membros.',
    list: 'Com acesso',
    you: '{name} (você)',
    since: 'Desde {date}',
    linked: 'É {person} no cadastro',
    guestLinked: 'Vê só o que {person} deve',
    accessOf: 'Acesso de {name}',
    lastOwner:
      'Você é o único dono. Para sair ou mudar o seu acesso, torne outra pessoa dona primeiro.',
    /** O que cada um vê, com as palavras do convite. */
    access: { owner: 'Dono', editor: 'Ver e lançar', viewer: 'Só ver', person: 'Só o que deve' },
    roleChanged: 'Acesso de {name}: {role}.',
    makeOwner: {
      title: 'Dar a {name} o acesso de dono?',
      message:
        '{name} vai poder convidar e remover pessoas, mudar o seu acesso e arquivar o espaço.',
      confirm: 'Dar acesso de dono',
    },
    demoteSelf: {
      title: 'Deixar de ser dono?',
      message:
        'Você não vai mais convidar nem remover pessoas, e os convites que mandou são cancelados. Só outro dono pode devolver esse acesso.',
      confirm: 'Deixar de ser dono',
    },
    remove: {
      action: 'Remover',
      label: 'Remover {name}',
      title: 'Remover {name}?',
      member:
        '{name} deixa de ver este espaço na hora, e os agentes de IA que conectou perdem o acesso. O que lançou continua aqui.',
      guest: '{name} deixa de ver o que deve. O cadastro e os lançamentos continuam aqui.',
      done: '{name} não tem mais acesso.',
    },
    leave: {
      action: 'Sair do espaço',
      title: 'Sair de {name}?',
      message:
        'Você deixa de ver este espaço na hora. O que você lançou continua nele. Para voltar, só com outro convite.',
      done: 'Você saiu de {name}.',
    },
    invitations: {
      title: 'Convites sem resposta',
      loadError: 'Não foi possível carregar os convites.',
      until: 'Vale até {date}',
      expired: 'Venceu em {date}',
      forPerson: 'É {person} no cadastro',
      resend: 'Reenviar',
      resendLabel: 'Reenviar o convite de {email}',
      resent: 'Convite reenviado para {email}. O link anterior não vale mais.',
      cancel: 'Cancelar convite',
      cancelLabel: 'Cancelar o convite de {email}',
      cancelTitle: 'Cancelar o convite de {email}?',
      cancelMessage: 'O link que a pessoa recebeu deixa de funcionar.',
      keep: 'Manter convite',
      cancelled: 'Convite cancelado.',
    },
    invite: {
      action: 'Convidar alguém',
      title: 'Convidar para {name}',
      email: 'E-mail',
      emailHint: 'A pessoa precisa entrar no app com este e-mail.',
      access: 'O que a pessoa vai poder fazer?',
      options: {
        editor: 'Vê todos os gastos, saldos e reservas, e pode lançar, mudar e excluir.',
        viewer: 'Vê todos os gastos, saldos e reservas, sem mudar nada.',
        person: 'Vê apenas a parte dela nas compras e o que já pagou. Nada mais do espaço aparece.',
      },
      person: 'Quem é no cadastro?',
      personRequired: 'Escolha de quem são as contas que a pessoa vai ver.',
      personHint: 'O que ela vai ver é a conta desta pessoa.',
      personOptional: 'Quem é no cadastro? (opcional)',
      personOptionalHint: 'Se vocês dividem gastos, ela também acompanha o que deve.',
      personPlaceholder: 'Escolha uma pessoa',
      noPeople: 'Ainda não há outra pessoa no cadastro.',
      addPerson: 'Cadastrar em Pessoas',
      someone: 'A pessoa',
      summary: {
        editor: '{who} vai ver tudo em {workspace} e poder lançar, mudar e excluir.',
        viewer: '{who} vai ver tudo em {workspace}, sem poder mudar nada.',
        person: '{who} vai ver só o que {person} deve a você.',
      },
      submit: 'Enviar convite',
      sent: 'Convite enviado para {email}. Vale por 7 dias.',
      unverified: 'Para convidar alguém, confirme antes o seu e-mail. O link foi para {email}.',
    },
  },
  /** `/convite` (FE-142): a primeira tela do app que a pessoa convidada vê. */
  acceptInvite: {
    loading: 'Abrindo o convite…',
    accepting: 'Aceitando o convite…',
    title: '{inviter} convidou você',
    /** Só para quem não entrou: pode nunca ter ouvido falar do app. */
    about: 'O Tudo Acertado organiza os gastos do mês e as contas entre pessoas.',
    access: {
      editor:
        'Você vai ver os gastos, os saldos e as reservas do espaço “{workspace}”, e poder lançar, mudar e excluir.',
      viewer:
        'Você vai ver os gastos, os saldos e as reservas do espaço “{workspace}”, sem mudar nada.',
      person:
        'Você vai ver a sua parte nas compras, o que já pagou e quanto falta. O resto do espaço “{workspace}” não aparece para você.',
    },
    until: 'O convite é para {email} e vale até {date}.',
    accept: 'Aceitar convite',
    later: 'Agora não',
    signIn: 'Entrar para aceitar',
    hasAccount: 'Você já tem conta com este e-mail.',
    signUpTitle: 'Crie sua conta para aceitar',
    done: 'Pronto. O espaço “{workspace}” já está na sua conta.',
    donePerson: 'Pronto. Aqui está a sua parte.',
    mismatch: {
      title: 'Este convite é para outro e-mail',
      body: 'Você entrou como {current}, e o convite é para {email}. Para aceitar, abra a conta desse e-mail. A sua continua logada neste aparelho.',
      switch: 'Abrir a conta de {name}',
      signIn: 'Entrar com esse e-mail',
      signUp: 'Criar conta com esse e-mail',
    },
    invalid: {
      title: 'Este convite não vale mais',
      body: 'Ele venceu, foi cancelado ou já foi usado. Peça outro a quem convidou você.',
      signIn: 'Já aceitei. Entrar',
    },
    missing: {
      title: 'Abra o link do convite',
      body: 'Esta tela só funciona pelo link do e-mail. Se ele se perdeu, peça outro a quem convidou você.',
    },
    error: 'Não deu para abrir o convite',
    open: 'Abrir o app',
  },
} as const;
