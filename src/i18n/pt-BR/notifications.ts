export const notifications = {
  /** Lembretes de vencimento neste aparelho (FE-158). */
  notifications: {
    title: 'Notificações',
    description:
      'Um aviso quando algo vence ou uma assinatura vai renovar, mesmo com o app fechado.',
    thisDevice: 'Receber neste aparelho',
    thisDeviceOf: 'Avisar neste aparelho sobre a conta de {name}',
    test: 'Mandar um teste',
    testSent: 'O teste está a caminho. Chega em alguns segundos.',
    turnedOn: 'Notificações ligadas neste aparelho',
    notSaved: 'A mudança não foi salva',
    needsInstall: 'No iPhone, primeiro ponha o app na tela inicial.',
    howToInstall: 'Ver como',
    denied: {
      ios: 'Estão bloqueadas nos ajustes do iPhone. Para ligar, abra Ajustes, Notificações, Tudo Acertado.',
      app: 'Estão bloqueadas nos ajustes do sistema. Para ligar, abra as informações do app Tudo Acertado e permita as notificações.',
      browser:
        'Estão bloqueadas no navegador. Para ligar, toque no ícone ao lado do endereço desta página e permita as notificações.',
    },
    everywhere: 'Em todos os seus aparelhos',
    dueReminders: 'Lembretes de vencimento e renovação',
    hour: 'Horário',
    when: 'Avisar',
    days: {
      none: 'só no dia',
      one: 'no dia e 1 dia antes',
      two: 'no dia e 2 dias antes',
      three: 'no dia e 3 dias antes',
    },
    includeIncome: 'Incluir o que tenho a receber',
    showDetails: 'Mostrar nomes e valores',
    badge: 'Número no ícone',
    badgeHint: 'Quantas contas vencem hoje ou estão atrasadas, nos seus espaços.',
    showDetailsHint: 'Aparece também com a tela bloqueada.',
    invite: {
      question: 'Quer ser avisado no dia do vencimento?',
      accept: 'Quero',
      dismiss: 'Agora não',
    },
  },
} as const;
