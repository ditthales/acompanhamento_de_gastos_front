export const passkeys = {
  /** Chaves de acesso (FE-160). O nome segue o que cada aparelho chama a sua biometria. */
  passkeys: {
    title: {
      apple: 'Entrar com Face ID ou Touch ID',
      android: 'Entrar com digital ou rosto',
      other: 'Entrar com chave de acesso',
    },
    description:
      'Para não digitar a senha. A chave fica no aparelho e vale nos outros que usam a mesma conta da Apple ou do Google. A senha continua funcionando.',
    list: {
      title: 'Chaves de acesso',
      created: 'Criada em {date}',
      neverUsed: 'Ainda não usada',
      usedToday: 'Usada hoje',
      usedYesterday: 'Usada ontem',
      usedOn: 'Usada em {date}',
    },
    create: {
      open: 'Criar chave neste aparelho',
      intro: 'Confirme a senha. Depois, o aparelho pede para reconhecer você.',
      name: 'Nome da chave',
      nameHint: 'Para reconhecer o aparelho na lista.',
      defaultName: 'Computador',
      submit: 'Criar chave',
      passwordRequired: 'Digite a senha atual.',
      done: 'Chave criada. Da próxima vez, entre com ela.',
      failed: 'Não foi possível criar a chave. Tente de novo.',
      alreadyHere: 'Este aparelho já tem uma chave desta conta.',
      tooMany: 'Você já tem 10 chaves. Apague uma para criar outra.',
    },
    rename: {
      action: 'Renomear',
      label: 'Renomear {name}',
      title: 'Renomear chave',
      submit: 'Salvar',
    },
    remove: {
      action: 'Apagar',
      label: 'Apagar {name}',
      title: 'Apagar a chave {name}?',
      done: 'A chave {name} não entra mais.',
      message: {
        apple:
          'Ela deixa de entrar no Tudo Acertado na hora, mas pode continuar aparecendo no aparelho. Para tirá-la de lá, apague também no app Senhas.',
        android:
          'Ela deixa de entrar no Tudo Acertado na hora, mas pode continuar aparecendo no aparelho. Para tirá-la de lá, apague também no Gerenciador de senhas do Google.',
        other:
          'Ela deixa de entrar no Tudo Acertado na hora, mas pode continuar aparecendo no aparelho. Para tirá-la de lá, apague também no gerenciador de senhas do aparelho.',
      },
    },
    invite: {
      title: {
        apple: 'Da próxima vez, entre com Face ID ou Touch ID',
        android: 'Da próxima vez, entre com digital ou rosto',
        other: 'Da próxima vez, entre com uma chave de acesso',
      },
      body: 'Sem digitar e-mail nem senha.',
      action: 'Criar chave',
      dismiss: 'Dispensar',
    },
  },
} as const;
