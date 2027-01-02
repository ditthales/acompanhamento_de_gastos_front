# Tudo Acertado · App web

App web do Tudo Acertado: React + TypeScript + Vite, TanStack Query, React Router, React Hook Form + Zod,
Mantine e MSW. Consome a API de
[`acompanhamento_de_gastos_back`](https://github.com/ditthales/acompanhamento_de_gastos_back).

A especificação de cada tela está no repositório de documentação
[`acompanhamento_de_gastos`](https://github.com/ditthales/acompanhamento_de_gastos), em
`frontend/`. Cada issue deste repositório (`FE-xxx`) aponta para a seção correspondente.

## Requisitos

- Node.js 26 (`nvm use` lê o `.nvmrc`)

## Rodando

### Sem backend (mocks)

```sh
cp .env.example .env   # já vem com VITE_USE_MOCKS=true
npm install
npm run dev            # http://localhost:5173
```

Com `VITE_USE_MOCKS=true` o [MSW](https://mswjs.io) intercepta as chamadas no navegador usando os
mesmos handlers dos testes (`src/test/handlers/`), com o cenário de `src/test/seed.ts`: Ana já
logada (senha `uma-senha-longa`), 3 ciclos (fechado, atual e planejado), cartões Inter e Nubank,
conta corrente, Parceira, Mãe e Bruno (a quem ela deve), regra 60/40 e alguns lançamentos. O MSW só entra no build quando os mocks
estão ligados.

### Contra a API real

```sh
# .env
VITE_API_URL=/
VITE_USE_MOCKS=false
API_PROXY_TARGET=http://localhost:3000
```

O Vite repassa `/v1` e `/health` para `API_PROXY_TARGET`, então app e API ficam na mesma origem.
Isso é necessário porque o cookie de refresh é `SameSite=Strict; Path=/v1/auth` (BE-013). Em
produção, app e API precisam estar no mesmo site (por exemplo `app.tudoacertado.com.br` e
`api.tudoacertado.com.br`).

## Variáveis

| Variável           | Onde        | O que faz                                                                                            |
| ------------------ | ----------- | ---------------------------------------------------------------------------------------------------- |
| `VITE_API_URL`     | bundle      | Base da API: URL absoluta ou `/` (mesma origem). Obrigatória quando os mocks estão desligados.       |
| `VITE_USE_MOCKS`   | bundle      | `true` liga o MSW no navegador.                                                                      |
| `APP_VERSION`      | só no build | Commit gravado no `version.json`. Sem ela, `dev`.                                                    |
| `API_PROXY_TARGET` | só no dev   | Para onde o `npm run dev` repassa `/v1` e `/health`. Não vai para o bundle (não começa com `VITE_`). |

O app valida as variáveis `VITE_*` no boot (`src/config.ts`) e não renderiza se faltar alguma: a
mensagem lista todos os problemas.

## Scripts

| Script                  | O que faz                                                             |
| ----------------------- | --------------------------------------------------------------------- |
| `npm run dev`           | Servidor de desenvolvimento                                           |
| `npm run build`         | Typecheck + build de produção em `dist/`                              |
| `npm run preview`       | Serve o `dist/`                                                       |
| `npm run lint`          | ESLint + Prettier                                                     |
| `npm run format`        | Formata tudo com Prettier                                             |
| `npm run typecheck`     | `tsc -b --noEmit`                                                     |
| `npm test`              | Vitest (`npm test -- --run` roda uma vez, como no CI)                 |
| `npm run test:affected` | Só os testes do que mudou em relação à `origin/dev`, como no CI       |
| `npm run test:watch`    | Vitest em modo watch                                                  |
| `npm run e2e`           | Teste de ponta a ponta contra a API real (ver abaixo)                 |
| `npm run pwa:assets`    | Refaz as imagens do app instalado (ver "App na tela inicial")         |
| `npm run api:types`     | Gera `src/api/types.ts` a partir do `openapi.json` (não editar à mão) |

## Teste de ponta a ponta

`npm run e2e` percorre o fluxo principal com o build de produção, a API e o banco de verdade
(FE-105): cadastro, primeiro acesso, despesa dividida, valor combinado, acerto, fechamento, ciclo
seguinte e novo login. Roda no Chromium, no tamanho de computador e de celular.

```sh
# no repositório do backend
docker compose up --build --detach --wait

# aqui
npx playwright install chromium   # só na primeira vez
npm run e2e
```

- A API é procurada em `http://localhost:3000`; para outra, use `API_PROXY_TARGET`.
- A porta 4173 é do app. Fora do CI, um `vite preview` já aberto nela é reaproveitado, com o build
  que ele estiver servindo.
- Cada execução cria contas novas, então serve qualquer banco de desenvolvimento.
- A API aceita 10 cadastros por minuto por IP. Para repetir muitas vezes, use `--workers=1`.

No CI, o `e2e.yml` roda em todo PR: contra a `dev` do backend e, no PR do marco, contra a `main`. Lá o
app fica atrás do proxy com a configuração de produção (o `Caddyfile` e o `publish-front.sh` do
backend, com certificado de teste), e `E2E_BASE_URL` aponta para ele. Assim o teste também confere
rotas, sessão e a Content-Security-Policy em todas as telas. Quando falha, guarda vídeo, imagem e os
logs da API e do proxy por 7 dias.

No PR para a `dev`, roda o que a mudança alcança (FE-186): numa tela comum, só o `fluxo-principal`, nos dois
tamanhos; em login, notificação, uso sem internet ou instalação, também o teste daquele assunto; só em
documentação ou testes, nada. Em `src/app/`, `src/api/`, `e2e/`, dependências ou configuração, tudo. A tabela é
a `E2E_SPECS`, em `scripts/ci/affected.ts`, e um teste cobra que todo arquivo de `e2e/` esteja nela. O PR da
`dev` para a `main` roda todos.

Se o mesmo app já passou com o mesmo backend nos últimos 7 dias, o e2e é pulado, e o CI também (D-059). Para testar
assim mesmo: Actions > E2E (ou CI) > Run workflow, com `force` marcado.

## Produção

O app fica em `https://app.tudoacertado.com.br`, no mesmo servidor da API (FE-110). Cada merge na
`main` publica sozinho, depois que o CI passa ([`deploy.yml`](.github/workflows/deploy.yml)): gera o
build, envia por SSH e o servidor troca a versão de uma vez. Se a versão nova não aparecer, ele volta
para a anterior e o job fica vermelho.

- **Mudou o contrato da API?** Publique o backend antes.
- **Ver a versão no ar:** `https://app.tudoacertado.com.br/version.json` mostra o commit.
- **Voltar uma versão:** Actions → Deploy → Run workflow, com os 40 caracteres de um commit da `main`.
  Quem está com o app recebe a versão antiga como se fosse uma nova. Não volte para antes da FE-153: sem o
  `sw.js`, os aparelhos ficariam na versão que já guardaram. Nesse caso, tire o service worker do ar.
- **Tirar o service worker do ar** (FE-153), se ele prender alguém numa versão: publique com
  `selfDestroying: true` no `VitePWA` do `vite.config.ts`. Cada aparelho apaga o app guardado e recarrega na
  próxima vez que abrir. Deixe assim até ninguém mais ter a versão com ele.
- **Erro no navegador de alguém** (FE-115): o app publicado avisa a API, que escreve `erro no app` no log
  com a mensagem, a pilha, a tela e o commit (`release`). Para ler a pilha, baixe `source-maps-<commit>`
  na execução do Deploy, em Actions (90 dias), e rode, para cada `arquivo.js:linha:coluna`,
  `npx source-map-cli@1.0.1 resolve arquivo.js.map <linha> <coluna>`. Mensagem e rota saem sem textos,
  números, e-mails e ids; rede fora do ar, `4xx` e extensões do navegador não são enviados.
- **Quem está com o app aberto** continua na versão que abriu, guardada no aparelho, e vê "Há uma versão nova".
  Os arquivos das 3 versões anteriores também ficam no servidor.
- **Segredos do repositório:** `DEPLOY_SSH_KEY`, `DEPLOY_HOST`, `DEPLOY_PORT` e `DEPLOY_KNOWN_HOSTS`.
  Como criar a chave está no
  [`deploy/README.md`](https://github.com/ditthales/acompanhamento_de_gastos_back/blob/main/deploy/README.md)
  do backend.
- **CSP:** só carrega o que vem do próprio app e só fala com a API. Os schemas importam o `z` de
  `@/lib/zod`, que desliga o `new Function` do Zod. Os estilos usam `'unsafe-inline'`: o Mantine cria
  `<style>` na tela, e um nonce exigiria gerar o `index.html` a cada acesso.

## Contrato da API

O `openapi.json` na raiz é copiado do backend (`npm run openapi` lá) a cada marco. Depois de
copiar, rode `npm run api:types` e faça commit dos dois arquivos. O CI gera os tipos de novo e
falha se `src/api/types.ts` estiver diferente do que o `openapi.json` produz.

Os `types.ts` de cada feature só dão nomes aos schemas gerados
(`components['schemas']['Account']`), nunca reescrevem campos. Hoje o contrato cobre auth, `/v1/me`,
workspaces, pessoas, contas, categorias, regras de divisão, ciclos (com resumo, checklist, totais
por categoria e faturas), lançamentos, parcelamentos (com projeção e saldo por credor),
recorrentes, acertos e saldos (extrato da pessoa e saldos do ciclo), orçamentos, reservas, comparação de
ciclos, agentes de IA (acessos e autorização), histórico de alterações e o corpo de erro com o catálogo de códigos (`openapi.json` do
fim do M13 do backend). Nenhuma resposta da API tem tipo escrito à mão
(#43); as listas também usam o schema gerado (`AccountList`, `PersonList`…).

## Estrutura

```
src/
  app/            # roteador, providers, layout, tema
  api/            # cliente HTTP, tipos gerados, chaves de cache
  features/<área>/{components,hooks,pages,__tests__}
  components/     # componentes base (MoneyInput, CategoryChip…)
  lib/            # money.ts, dates.ts, expression.ts
  i18n/           # todos os textos da interface, um arquivo por módulo, lidos com t('chave')
  test/           # setup do Vitest, handlers do MSW, fábricas de dados
```

Alias `@/` aponta para `src/`.

## Decisões

- **Biblioteca de componentes: [Mantine](https://mantine.dev).** Traz prontos e acessíveis os
  componentes que as telas usam (diálogos, menus, selects com busca, `AppShell` responsivo,
  notificações e campos de data), sem precisar de Tailwind nem copiar código de componentes para
  o repositório. O tema fica em `src/app/theme.ts`.
- **Ícones: [Tabler](https://tabler.io/icons) (`@tabler/icons-react`)**, a biblioteca que o
  Mantine usa nos exemplos. Importação nomeada por ícone (`import { IconPlus } from
'@tabler/icons-react'`): o pacote é `sideEffects: false` e o build leva só os ícones usados.
  Ícone decorativo leva `aria-hidden="true"`; o nome acessível fica no botão (`aria-label`).
- **App na tela inicial (FE-150).** O `public/manifest.webmanifest` diz nome, cor e ícones, e o `index.html`, o
  que só o iPhone lê: ícone, título e telas de abertura. O **`id` do manifesto nunca muda**: é ele que diz ao
  navegador que é o mesmo app. Tudo nasce de `public/icons/icon.svg`: ao mudá-lo, rode
  `npm run pwa:assets http://localhost:5173`, com o app dos mocks aberto, e faça commit do resultado. Sem o
  endereço, as imagens da instalação (`screenshots/`) ficam como estão. iPhone com tamanho de tela novo pede
  uma linha em `SPLASH` (`scripts/pwa-assets.ts`) e um `<link>`; sem ela, só abre em branco. O iPhone não troca
  o ícone de quem já salvou o app.
- **Mais de um espaço (FE-140).** O espaço aberto é da aba (`sessionStorage`); o último escolhido no
  aparelho (`localStorage`) vale para abas novas e, sem ele, o padrão da pessoa. Trocar passa por
  `/trocar-espaco/:id?next=`, fora do `Layout`, e o `Layout` tem `key` pelo espaço: nada do anterior fica
  na tela. Preferência que depende do espaço leva o id dele na chave. Num espaço arquivado, `useCan` só
  deixa ler; `evenArchived` é para o que o dono continua consultando. Formulário fora de diálogo chama
  `useUnsavedForm(isDirty)`, para a troca perguntar antes de perder o digitado.
- **Convite (FE-142).** `/convite` fica fora dos dois guardas: a sessão começa ou acaba com a tela aberta.
  O código sai da URL e fica no `sessionStorage` da aba até ser aceito, o único segredo que vai para lá.
- **D-039 · Quem só vê o que deve tem um app reduzido (FE-143).** O cadastro cria um espaço próprio para
  toda pessoa. Enquanto ele está vazio (sem conta, pessoa nem ciclo) e ela tem conta com alguém, o app é só
  `/o-que-devo` e as configurações dela, na moldura `DebtsOnlyLayout`; os outros endereços levam para lá.
  "Organizar meus gastos" abre o primeiro acesso, e o app inteiro aparece quando ela cadastra a primeira
  coisa. Nada fica gravado: `useDebtsOnly()` decide pelos dados. Quem usa o app para si vê "O que devo" no menu.
- **O combinado em "O que devo" (FE-164, D-047 do backend).** A pessoa ligada vê em cada ciclo o que combinou
  pagar e o que ficou para o próximo, com as contas e as palavras do extrato da dona (`features/people/balance.ts`).
  `ownerView` (`features/debts/lib/owner-view.ts`) troca os nomes dos campos, que na visão dela são o contrário:
  o que ela pagou é o que a dona recebeu. Regra nova no extrato vale nas duas telas.
- **D-042 · Dados guardados no aparelho, só no app instalado (FE-156).** Até aqui, nenhum dado financeiro ficava no
  aparelho. Para consultar sem internet, o app aberto pelo ícone guarda por até 7 dias as respostas já vistas e o
  mínimo da sessão (nunca token, senha nem e-mail). No navegador comum nada fica, porque o computador pode ser
  emprestado. Não há cifra nossa: a chave teria que ficar no mesmo lugar, e quem protege é o bloqueio do aparelho.
  Sair, ter a sessão recusada, excluir a conta, entrar de novo ou desligar a opção apaga tudo.
- **D-043 · Fila de lançamentos no aparelho (FE-157).** No app instalado, o lançamento novo feito sem resposta do
  servidor fica no aparelho e é enviado depois, na ordem. É a única escrita sem conexão. A fila é de cada pessoa e
  espaço e, ao contrário do que se guarda para consultar (D-042), sobrevive a uma sessão vencida: espera a mesma
  pessoa entrar de novo, e outra conta não a vê nem envia. Sair pelo botão avisa e, se a pessoa insistir, apaga.
  Os totais não contam com a fila, porque quem calcula é o servidor.
- **D-045 · Ver e apagar chaves de acesso em qualquer aparelho (FE-160).** A issue pedia que nada novo aparecesse sem
  biometria. Quem já tem alguma chave vê a seção assim mesmo, sem o botão de criar: é por onde se apaga a de um
  telefone perdido, a partir de um computador comum. Quem não tem chave nenhuma continua sem ver nada.
- **D-052 · A aba escolhe a conta, e o que é de uma não aparece na outra (FE-172).** O navegador pode ter sessão de
  até 5 contas (D-050 do backend). Abre a da aba; senão, a última usada no aparelho; senão, o login mais recente.
  Trocar não pede senha, porque a sessão já está aberta ali, e se falhar nada muda. Sair encerra só a conta aberta e
  não entra em outra sozinho: ver as finanças de outra pessoa é sempre uma escolha. Preferências e dados guardados
  no aparelho são de cada conta, o que muda a D-042: entrar com outra conta não apaga mais os da primeira, que saem
  quando ela sai ou quando o servidor diz que não está mais logada.
- **D-046 · O valor do ciclo no extrato é o combinado (FE-163).** O extrato e o PDF mostravam a dívida inteira no
  ciclo, e o que passava do combinado ficava fora da conta do seguinte. Agora o ciclo vale o que se espera
  receber nele (`pending_cents`), e o resto entra no próximo como saldo de meses anteriores, marcado como
  previsão até o ciclo fechar. O total no topo continua sendo a dívida inteira: o combinado adia, não perdoa.
  No ciclo fechado vale o saldo real, porque lá nada fica para depois, e o combinado antigo esconderia um resto
  que não foi transferido. O painel não muda.
- **D-053 · O extrato não mostra vencimento, e prestações e recorrentes vêm primeiro (FE-175).** Vale para o extrato, o
  PDF e "O que devo". O que se repete todo mês fica junto no topo, e o resto, por data. Prestação e recorrente não
  mostram data nenhuma: a deles é o vencimento ou o início do ciclo, posta pelo sistema. Parte igual ao valor inteiro
  não diz "Parte de". A data de um acerto continua, porque é quando o pagamento aconteceu.
- **D-054 e D-055 · Reserva sem alvo e ajuste do saldo (FE-176).** As regras são do backend (BE-215). Aqui: sem alvo, a
  reserva mostra só o saldo, sem barra nem previsão, e a data desejada some do formulário. "Ajustar saldo" pede
  quanto há agora, e não quanto rendeu, porque é esse número que o banco mostra.
- **D-056 · O ciclo inteiro em PDF, para guardar em papel (FE-177).** Serve para ciclo fechado, atual, planejado e
  reaberto, e a situação vai no topo, em todas as páginas e no nome do arquivo. É para quem usa o app, e não para a
  outra pessoa: ao contrário do extrato (D-027, D-053), mostra vencimentos, contas, observações e quem deve a quem.
  Tudo o que é do ciclo entra, e uma seção sem dados diz que não há nada, para ninguém achar que faltou folha.
  Pré-pagos ficam fora, porque não são do ciclo (D-048 do backend). `cycle-pdf/fetch.ts` busca direto na API, sem o
  cache da tela, e confere as somas: se alguém mexeu no ciclo no meio, busca de novo, e na segunda vez desiste. Papel
  errado ou incompleto é pior que nenhum. `cycle-pdf/document.ts` decide o que o papel diz, com poucos blocos
  genéricos, sem saber de desenho. Visto por outro membro do espaço, "eu" vira o nome do dono dos números.
- **D-058 · O PDF da pessoa é um resumo, não uma cobrança (FE-181).** O topo dizia "Mãe deve a Ana" com o valor em
  letra gigante, e isso constrange quem recebe. Agora abre com um cumprimento, e o total vem depois, em tamanho de
  texto. "Deve" não aparece em lugar nenhum: a direção é sempre "De Mãe para Ana", nos dois sentidos. Muda a forma
  de falar da D-027; o que entra no arquivo é o mesmo. As telas do app e o PDF do ciclo (D-056) não mudam.
- **D-059 · O mesmo conteúdo não é testado duas vezes (FE-182).** O CI rodava igual no PR para a `dev`, no PR para a
  `main` e antes do deploy. Quando tudo passa, ele guarda por 7 dias a prova `ci-full-<tree>`; o tree é o resumo que o
  Git faz de todos os arquivos. Com prova, os testes são pulados e o CI termina verde, o que libera o deploy. A prova do
  e2e leva também o tree do backend. Arquivo diferente, falha na consulta ou prova de um fork fazem rodar tudo. Código:
  `scripts/ci/find-proof.sh`. É a mesma regra do backend (BE-218).
- **O CI em partes (FE-183).** Lint, tipos e build rodam num job (`quality`), e os testes, em três máquinas ao mesmo
  tempo (`test`, com `vitest --shard`). O CI só fica verde com todos verdes. Um arquivo de teste não se divide entre as
  máquinas: se um passar de uns 30 segundos, divida o arquivo ou troque a espera de tempo real.
- **D-060 · Lançamento novo começa como não pago (FE-187).** Sem vencimento, a despesa ou a receita nascia paga, e o
  Thales precisava desmarcar toda vez. Agora "Já pago" começa desmarcado, com ou sem vencimento, e o app manda sempre
  `settled` por extenso: o padrão da API (BE-071) continua sendo pago quando não há vencimento. Cartão e despesa paga por
  outra pessoa não mudam.
- **Recorrente com intervalo livre (FE-188; D-061 do backend).** "Repete" começa em "Todo mês", que não muda nada e não
  manda o intervalo. As opções prontas são 3 meses, 6 meses e ano; "Personalizado" aceita de 1 a 999 dias, semanas,
  meses ou anos. Fora do mensal, a data da próxima renovação fica no lugar do dia e do "Começa em", e "A cada 1 mês"
  vale como mensal. Na edição, a data mostrada é a próxima (`next_on`), e só vai no corpo se algo do calendário mudar;
  mudar marca sozinho "Atualizar também os lançamentos pendentes". Código: `features/recurring/lib/interval.ts`.
- **Aviso de renovação (FE-189; D-062 do backend).** Despesa recorrente que não é mensal aparece no painel do ciclo, abaixo
  do que vence, quando está perto de renovar. Quem decide a antecedência é a API (um quarto do intervalo, no máximo 30
  dias); o app só conta os dias que faltam. O aviso não pode ser dispensado: some quando a renovação passa, é paga ou é
  apagada. Ciclo fechado não mostra. A chave `keys.renewals` fica entre os ciclos, como a de `due-items`, para pagar ou
  apagar um lançamento atualizar o aviso. Código: `features/recurring/hooks/useRenewals.ts`.
- **Testes por módulo (FE-185, parte da D-059).** No PR para a `dev`, rodam os testes dos módulos alterados, os dos
  módulos que usam um arquivo alterado e, sempre, os de `src/app/__tests__`, que abrem o app inteiro. Lint, tipos e
  build são sempre inteiros. Mudança em `src/app/`, em `pt-BR/common.ts`, na base dos testes (`src/test/`, menos
  `handlers/`), nas dependências, na configuração ou num arquivo que a regra não conhece roda tudo. O PR da `dev` para a
  `main` roda tudo. Regra em `scripts/ci/affected.ts`, e o resumo da execução diz o que rodou e por quê. Arquivo novo em
  `src/test/handlers/` com nome diferente do módulo entra em `HANDLER_MODULES`.
- **A folha do ciclo em PDF (FE-178).** `cycle-pdf/render.ts` desenha em A4 retrato, com 20 mm dos dois lados para os
  furos da pasta e 15 mm em cima e embaixo. Tudo se lê em preto e branco e sem fundo cheio. O contorno do quadro da
  situação (grosso no fechado, simples no atual e no reaberto, tracejado no planejado) se repete no alto de todas as
  páginas. `lib/pdf/page.ts` é a base que o extrato da pessoa (A5) também usa, com a fonte e a biblioteca;
  `lib/pdf/table.ts` mede as colunas. Esses arquivos ficam fora do que o app guarda ao instalar pelo nome que têm no
  build (`PDF_FILES`, no `vite.config.ts`): ao criar outro PDF ou renomear um deles, confira o build.
- **"PDF do ciclo" (FE-179).** No painel do ciclo e no menu de cada linha de `/ciclos` (para `viewer`, a única opção do
  menu). `CyclePdfDialog` diz o que vai sair conforme o selo e avisa dos lançamentos que ainda esperam envio. O
  arquivo é preparado ao abrir (`useCyclePdf`), porque a folha de compartilhar do iPhone só abre logo depois de um
  toque. Fechar cancela as buscas; abrir de novo prepara outro, com a hora certa. Nada disso passa pelo cache do
  TanStack Query, que fica guardado no aparelho.
- **De quem são os números (FE-143).** "Eu" é uma pessoa só por espaço, quem o criou. Os outros membros veem
  um aviso, uma vez, dizendo de quem são "você" e "minha parte" (`PointOfViewNote`).
- **Componentes base** (`src/components/`, FE-006), um arquivo por componente:
  - `MoneyInput`: guarda o texto livre, lê com `evalMoneyExpression` e entrega centavos ou `null`
    (`value`/`onChange`, pronto para o `Controller` do React Hook Form). `compactPreview` só mostra o
    resultado quando o texto é uma conta, e mudar `revision` descarta o digitado (listas, FE-090). Mostra `= R$ 280,63`
    numa região `aria-live`. Negativo só com `allowNegative`. O texto digitado (a expressão) fica
    como está ao sair do campo; valor novo vindo de fora vira `1.234,56` (`formatMoneyInput`).
  - `MoneyText`: o único jeito de mostrar dinheiro (`formatMoney`); `tone="auto"` deixa negativo
    vermelho e receita (`income`) verde.
  - `CategoryPicker`: código exato + Enter seleciona na hora, mesmo com outra opção destacada;
    busca por código ou nome sem acentos; árvore `pai › filha` com o chip. Lê todas as categorias
    uma vez (`keys.categories`) e filtra o `scope` no cliente (`both` entra sempre).
  - `CategoryChip`: texto preto ou branco pela luminância (`src/lib/color.ts`); sem cor, cinza
    neutro.
  - `AccountPicker` (agrupado em Cartões, Contas, Empréstimos e Outros; `kinds` filtra) e
    `PersonPicker` (`excludeSelf`), sobre o `Select` do Mantine.
  - `ConfirmDialog`: foco no Cancelar, Esc cancela, botão vermelho por padrão.
  - `Toast`: `toast.success(msg, { onUndo })` e `toast.error(msg)`, com `@mantine/notifications`
    (até 3 na tela, o resto em fila). O `<Toaster />` fica em `AppProviders`.
  - `DataTable`: colunas declarativas, `sum` na coluna põe a soma no rodapé; até 640 px vira
    lista de cartões. Sem linha clicável: para abrir um item, ponha um link na célula.
  - `EmptyState`: ícone, título, texto e ação principal.
  - Nos testes, `renderWithProviders(ui)` (`src/test/render.tsx`) monta os providers com a sessão
    logada pelos mocks.
- **Telas de cadastro** (`src/components/registry/`, FE-020, reaproveitadas de FE-021 a FE-024):
  - `RegistersLayout`: abas de `/cadastros/*` (Contas e cartões, Categorias, Orçamentos, Divisão,
    Recorrentes);
    `/cadastros` abre Contas.
  - `RegistryPage`: título, explicação, busca, "Mostrar arquivados" e o botão "Novo" (só
    `editor`; `viewer` vê um aviso de somente leitura).
  - `SidePanelForm`: formulário em painel lateral à direita no computador e em diálogo de tela
    cheia no celular (até 48em).
  - `ArchiveAction`: "Arquivar" com confirmação que explica que o histórico continua; arquivados
    têm "Restaurar" (`PATCH { archived: false }`). Quem chama trata a recusa do servidor.
- **Primeiro acesso** (`/bem-vindo`, FE-014, `features/onboarding/`): cinco passos, da conta vazia ao
  primeiro ciclo aberto. O cadastro cai aqui, e `/` também, enquanto `cycles_count` for 0; com
  algum ciclo, a rota volta para `/`. O progresso vem dos dados (`useOnboardingProgress`: contadores
  do `GET {ws}`, regras e recorrentes): ao abrir ou recarregar, o passo atual é o primeiro vazio que
  não foi pulado (`firstPending`). Os pulados ficam em `readPreference('onboarding-skipped')`, que o
  logout apaga. A Divisão só aparece com alguma pessoa cadastrada. Os passos 1 a 4 (`EntryStep`)
  usam os formulários dos cadastros com `compact` e `initial` (sugestões em `suggestions.ts`), e
  cada item é salvo na hora. Os recorrentes vão com `apply_to_open_cycles: false`, porque o ciclo
  do passo 5 já nasce com eles; num mês anterior ao corrente, o passo avisa que ficam de fora.
  O período do ciclo sai do dia do salário (FE-117, D-016 do backend): `suggestedPayday` traz o dia da
  maior receita recorrente, `fromPayday` calcula as datas e `upcomingDues` lista em que data cai cada
  conta já cadastrada (`dayInCycle`, a mesma conta do backend).
  "Configurar depois" leva a `/ciclos`, cujo estado vazio tem o link para continuar.
- **Cadastro por convite** (FE-111): `GET /v1/auth/registration` diz o modo. Em `invite`, `/cadastro`
  pede o código (ou o link inteiro colado); em `closed`, só avisa; se a leitura falhar, mostra o
  formulário e o servidor decide. `/entrar` só mostra "Criar conta" no modo `open`. Segredo que chega
  por link vem no fragmento (`#convite=…`) e é lido com `useHashSecret` (`src/lib/hash-secret.ts`),
  que o tira do endereço e do histórico.
- **Esqueci a senha** (FE-112): `/esqueci-a-senha` pede o link e nunca diz se o e-mail tem conta;
  `/redefinir-senha#token=…` troca a senha. As duas ficam fora do `RequireAnonymous`, para servir a
  quem está logado, que sai ao concluir. As telas sem menu usam `AuthFrame`, e a senha nova com
  confirmação, `NewPasswordFields`.
- **Confirmar o e-mail** (FE-113): `/confirmar-email#token=…` confirma ao abrir, com ou sem login.
  Quem não confirmou vê um aviso no topo (`VerifyEmailBanner`), que dá para dispensar por 7 dias, e o
  estado em Configurações. Enquanto falta confirmar, o `useMe` busca de novo ao voltar para a janela.
- **Conta de demonstração** (FE-148, `features/demo/`): `useIsDemo()` lê `user.is_demo` da sessão, sem
  outra busca. O `DemoBanner` fica no topo de todas as telas do menu e não dá para dispensar, porque a
  conta é compartilhada; no celular, uma linha que abre o texto completo. Configurações, agentes e
  `/autorizar` trocam o que a API recusa (`403 DEMO_ACCOUNT`) pelo `DemoNotice`. Os dados são refeitos
  às 5h com outros `id`: `useDemoRecovery` leva do ciclo que sumiu ao atual, com o cache limpo, e só uma
  vez seguida. Na demonstração, `useCycle` busca de novo ao voltar para a janela.
- **Seus dados e excluir a conta** (FE-114), em Configurações: o download passa pela memória
  (`api.download` e `saveFile`), porque exige o `Authorization`, e só vira arquivo se chegar inteiro.
  Excluir pede a senha, leva a `/conta-excluida` e faz a mesma limpeza do Sair (`session.forget()`).
- **Contas e cartões** (`/cadastros/contas`, FE-020): a lista lê `GET {ws}/accounts?include_archived=true`
  (`keys.accountsAll`, abaixo de `keys.accounts`, então os seletores e a tela invalidam juntos).
  Reordenar é por arrastar, com [`@dnd-kit/sortable`](https://dndkit.com) (alça com teclado:
  espaço, setas, espaço; anúncios em português). A ordem é global, a dos blocos da tela de
  lançamentos: ao soltar, as contas ativas são renumeradas de 1 a n e vai um `PATCH { sort_order }`
  para cada conta cuja posição mudou (`reorderAccounts`, em `features/accounts/order.ts`), com
  atualização otimista. Conta nova entra no fim (`sort_order` = maior + 1). Arquivar recusado por
  parcelamento ou recorrente abre um diálogo com os bloqueios e links, com os nomes buscados em
  `GET {ws}/installment-plans?state=all` e `GET {ws}/recurring-templates` só nessa hora.
- **Empréstimo nas contas** (FE-124, D-017): a conta do tipo Empréstimo diz com quem é a dívida; a
  despesa vem do parcelamento registrado nela. Por isso o `AccountForm` pede as parcelas ali mesmo
  (`LoanFields`), no cadastro e no primeiro acesso, e salvar faz `POST {ws}/accounts` e depois
  `POST {ws}/installment-plans`. "Próxima parcela a pagar" é a do ciclo atual (`useCurrentMonth`) ou,
  sem ele, a do mês de hoje. Se a segunda chamada falha, o formulário fica aberto e tentar de novo
  parte da conta já criada, com o mesmo id de parcelamento. Empréstimo sem nenhum parcelamento
  (`loanWithoutPlans`) mostra "Sem parcelas: não entra nas despesas" e o botão "Informar parcelas".
- **Receita não fica em cartão** (FE-125, D-018 do backend): com o tipo Receita, os formulários de
  recorrente e de lançamento não listam cartões (`excludeKinds={NOT_FOR_INCOME}` no `AccountPicker`),
  e trocar de Despesa para Receita limpa o cartão escolhido. Um cartão já gravado continua visível.
- **Orçamento nas despesas do ciclo** (FE-126, D-019 do backend): o que falta gastar de cada orçamento
  aberto entra em "A pagar" e no saldo projetado. No checklist é uma linha sem caixa
  (`BudgetChecklistItem`), porque não se paga. `useCloseBudget` fecha e reabre só naquele ciclo, pelo
  checklist ou pela lista de orçamentos. Na pizza, a reserva é uma fatia pontilhada fora do total. Por
  isso `invalidateBudgets` refaz também resumo, checklist e gráficos de todos os ciclos.
- **Orçamento geral** (FE-180, D-057 do backend): um limite sem categoria, "Gastos gerais", para os gastos do
  ciclo que não têm orçamento próprio, fora recorrentes e parcelas. Nas respostas é `category_id: null`; nos
  endereços da API e nas linhas da tela, `GENERAL_BUDGET` (`general`) no lugar do id (`budgetId`). Em Cadastros
  fica antes das categorias, mesmo sem limite, com o gasto do total de `GET …/transactions?budget=general`
  (`useGeneralSpending`). No painel e no checklist, abre os lançamentos com esse filtro e em "Só meu", para o
  total da lista ser o gasto do orçamento. Mudar o limite de uma categoria refaz essa lista também.
- **Contas por pessoa** (FE-127, D-020 do backend): receita com "Quem paga" e despesa fora do cartão com
  "Para quem" (`counterparty_person_id`) entram na conta da pessoa no ciclo, e não soltas no checklist.
  Na lista de lançamentos a linha diz "De Pai" ou "Para Pai". Quitado por um acerto
  (`settledWithPerson`), o selo é só leitura: o que se desfaz é o acerto, no extrato.
- **"Para quem" na prestação** (FE-136, D-025 do backend): o que eu pago em parcelas pode ir para uma pessoa
  (ela pagou à vista e eu devolvo). O local vira opcional, há o dia do pagamento, e em "Por credor" ela é a
  credora. No lançamento, o campo fica à vista, fora de "Mais opções". No cartão ele não vale.
- **Excluir parcelamento** (FE-138, D-026 do backend): na página da prestação e nos três pontinhos da parcela
  no checklist, também na já paga. O `DeletePlanDialog` serve aos dois: conta as parcelas que somem e, com
  parcela em ciclo fechado, diz quais ciclos reabrir em vez de excluir. Quitar ou cancelar mantém o histórico.
- **Excluir ciclo planejado** (FE-139, D-028 do backend): nos três pontinhos da lista de ciclos, só no
  planejado e no reaberto. O `DeleteCycleDialog` mostra o que foi feito à mão e some junto
  (`deletion-preview`); é um aviso, e confirmar apaga assim mesmo. Se era o ciclo lembrado no cabeçalho, o
  `Layout` volta para o atual.
- **Busca em todo o histórico** (`/busca?q=…`, FE-120): o cabeçalho abre a página (`/` ou `Ctrl K`, que não
  valem dentro de um campo nem com diálogo aberto) e o campo fica só nela. `useTransactionSearch` chama o
  mesmo `GET {ws}/transactions` da lista, sem `cycle_id`, a partir de 2 letras; texto e filtros moram na URL
  (`readSearchFilters`). Os grupos seguem a ordem dos ciclos (`groupByCycle`, com os nomes de
  `useAllCycles`), e só o total do topo é mostrado, porque o do grupo não vem da API. O destaque
  (`src/lib/highlight.ts`) compara sem acento e devolve posições do texto original.
- **Comparar ciclos** (`/comparar`, FE-121): receitas, despesas e categorias de 6 a 24 ciclos, tudo de uma
  chamada só (`GET {ws}/reports/cycles`, chave abaixo de `cycles`). Período, "Só meu", agrupamento e a
  categoria do gráfico moram na URL (`readCompareParams`); os "últimos" só trazem ciclos já começados, e o
  intervalo de meses traz também os planejados, listrados. A tabela tem todos os números do gráfico, e cada
  valor abre os lançamentos já filtrados. O destaque (`lib/change.ts`) compara o ciclo atual com a média.
  Nos mocks, os dez ciclos a mais vêm de `seedHistory`, que só entra no navegador.
- **Agentes de IA** (`/configuracoes/agentes`, FE-122): quem lê o espaço (`GET {ws}/agent-grants`), o endereço
  do servidor MCP (`agentServerUrl`, de `VITE_API_URL`) com o passo a passo do Claude, e a criação de tokens.
  O token vive só no estado do `CreateTokenDialog`, que a página monta e desmonta: a mutação usa
  `gcTime: 0` e a lista nunca o recebe. O acesso por OAuth se renova a cada uso, então o prazo dele diz "se
  não for usado". `viewer` não consulta a lista (a API recusa).
- **Autorizar um agente** (`/autorizar?request=<id>`, FE-123): a parte da pessoa no OAuth do backend (BE-165),
  fora do `Layout` e dentro do `RequireAuth`, que passa pelo login e volta. `useConsent` responde uma vez só e
  sai do app (`src/lib/leave-app.ts`) apenas para a URL da API, conferida por `safeReturnUrl`: `https:`, ou
  `http:` para este aparelho, no domínio que a tela mostrou. O `frame-ancestors 'none'` do Caddy vale em
  todas as rotas. Nos mocks, o pedido de `seedOAuthRequest` abre a tela.
- **Saldo no banco** (`BankBalance`, FE-161, D-034 do backend): a primeira linha das receitas do checklist, com
  "Tirar" e "Somar"; "Corrigir saldo" e "Parar de usar" ficam no menu. O saldo de agora vem pronto do resumo
  (`bank_balance_cents`) e acompanha o que é marcado, sem conta no app. Só o ciclo atual aceita mudança. Com
  saldo, o `SummaryCards` ganha o termo "No banco"; numa tela média, o projetado desce para a segunda linha
  (`@container`).
- **Histórico** (`/configuracoes/historico`, FE-130): o que mudou, quando, por quem e o valor de antes
  (`GET {ws}/audit-log`, D-033 do backend), só para o dono e só para consulta. Cada requisição é um item:
  `describeChange` (função pura, `features/audit/lib/`) escolhe a alteração principal para a frase e conta o
  resto ("fechou nov-26 (3 transferências)"), que abre em "Ver detalhes". Campo sem nome em `FIELDS` não
  aparece, e tabela nova do backend cai num texto genérico: ao criar uma, dê a ela uma frase em `WORDING`.
  Os nomes vêm dos cadastros, com os arquivados. Os filtros moram na URL (`readAuditFilters`); `?row_id=`
  é o histórico de um item, por onde chega o link "Histórico" do lançamento. "Quem mudou" só aparece quando
  o histórico tem mais de uma pessoa. A lista busca de novo a cada abertura (`staleTime: 0`), então nenhuma
  mutação precisa invalidá-la. Os mocks não gravam histórico: os eventos vêm de `seedAudit`.
- **Lançamento de ciclo fechado** (FE-120): de qualquer tela, abre só para consulta, num `fieldset`
  desligado, com "Reabrir" no aviso (`ClosedCycleAlert`).
- **Categorias** (`/cadastros/categorias`, FE-021): a lista lê
  `GET {ws}/categories?include_archived=true` (`keys.categoriesAll`, abaixo de `keys.categories`)
  e monta a árvore pai › filhas com `categoryTree` (`features/categories/tree.ts`). O código é
  opcional (como no backend, BE-036) e vira maiúsculas ao digitar. O seletor de pai só lista
  categorias principais ativas, sem a própria; quem tem subcategorias fica com o campo
  desabilitado (`max_depth`). Subcategoria pode "usar a cor do pai" (manda `color: null`; a API
  devolve a cor herdada). Toda escrita invalida `categories` e os gráficos por categoria de
  todos os ciclos (`queryKey[4] === 'category-totals'`). Arquivar uma categoria-pai avisa
  quantas filhas vão junto. O tipo `Category.code` é `string | null`: `CategoryChip` e
  `CategoryPicker` tratam categoria sem código.
- **Orçamentos** (`/cadastros/orcamentos`, FE-090, `features/budgets/`): a árvore das categorias de
  despesa com um campo de limite em cada uma. Grava ao sair do campo ou com Enter (`PUT`), vazio apaga
  (`DELETE`), Esc desfaz e um erro volta o valor antigo. As gravações da mesma categoria vão em fila
  (`scope` do `useMutation`), então a última vale. "Todos os ciclos" edita o limite padrão; "Só
  dez-26-jan-27" (`?escopo=ciclo`), o do ciclo selecionado no cabeçalho, com o padrão como sugestão no
  campo vazio e "Voltar ao padrão". O gasto ao lado é a minha parte, de `category-totals`
  (`useCategorySpending`), porque o `GET …/cycles/{id}/budgets` só lista quem já tem limite. Em ciclo
  fechado, "só este ciclo" mostra apenas os limites guardados nele, como o painel (BE-136). Por
  padrão só aparecem as categorias com limite; sem nenhum, a tela sugere as de maior gasto. Pai e
  filha com limite, ou filhas somando mais que o pai, dão um aviso. Toda escrita invalida
  `keys.budgetsAll` e o `keys.cycleBudgets` de todos os ciclos; fechar ciclo e arquivar categoria
  também, porque mudam os limites no servidor (D-008 do backend).
- **Reservas** (`/reservas`, FE-092, `features/goals/`): lê `GET {ws}/goals?include_archived=true`
  (`useGoals`, `keys.goals`) e mostra saldo, alvo, barra e a frase de `goalForecast` ("Faltam
  R$ 9.000,00 · 18 meses · jun/28"), só com os campos da API. A ordem é da tela (`sortGoals`): alvo
  mais próximo primeiro, depois as sem aporte mensal, as sem alvo, as atingidas e as arquivadas. "Total guardado"
  soma as ativas. Arquivar aparece na lista só para quem chegou ao alvo. Criar e "Definir aporte" abrem
  o formulário pela URL (`?dialog=nova-reserva` e `?dialog=editar-reserva&goal=…`). No celular, o item
  do menu fica em "Mais". Toda escrita invalida `keys.goals` e os ciclos, por causa do planejado.
- **Uma reserva** (`/reservas/:goalId`, FE-093): saldo, barra, previsão, aporte, data desejada e o
  histórico (`GET …/goals/{id}/movements`, 20 por página). Excluir um movimento pede confirmação e só
  aparece em ciclo não fechado; ciclo fora dos 24 recentes conta como fechado. O formulário
  (`GoalFormPanel`, no `Layout`) é o mesmo para criar e editar. A sugestão de aporte ao digitar a data
  é uma conta local (`suggestContribution`, a do BE-124); depois de salvar vale a da API. "Mudar também
  o ciclo atual e os já criados" (`apply_to_open_cycles`, ligada por padrão) aparece ao editar alvo,
  aporte ou saldo inicial, os três que mexem no planejado.
- **Aportar e retirar** (FE-094, `MovementDialog` no `Layout`): um diálogo pela URL
  (`?dialog=reserva&goal=…&tipo=aporte|retirada`, com `cycle` quando vem do checklist). Aportar já
  traz o que falta do planejado. O efeito ("O alvo passa de jun/28 para ago/28") é uma conta local
  (`movementEffect`, a do BE-124); o aviso depois de salvar usa a previsão da resposta. No checklist,
  as reservas têm linha própria (`GoalChecklistItem`): a caixa manda `fulfill_plan`, muda na hora e
  "Desfazer" exclui o aporte criado; "Não guardar neste ciclo" zera o planejado só daquele ciclo. Já
  feito, a caixa fica desabilitada e o nome leva ao histórico.
- **Ajustar saldo** (FE-176, `AdjustBalanceForm`, `tipo=ajuste` no mesmo diálogo): `PUT …/goals/{id}/balance`. O
  ajuste aparece no histórico sem ciclo, pode ser excluído mesmo com tudo fechado e não invalida os ciclos,
  porque não muda nada neles.
- **Pré-pagos** (`/pre-pagos`, FE-165, `features/prepaid/`): saldo de vales e outros cartões com recarga,
  só para acompanhar. Lê `GET {ws}/prepaid-cards?include_archived=true` (`usePrepaidCards`,
  `keys.prepaidCards`) e mostra o saldo e uma linha só embaixo, escolhida por `prepaidStatus`: recarga
  atrasada, saldo negativo, valor por dia, próxima recarga ou última conferência. As datas e o valor por
  dia vêm da API. Não há soma dos cartões, porque um vale não paga a conta do outro. Criar e editar abrem
  pela URL (`?dialog=novo-pre-pago` e `?dialog=editar-pre-pago&card=…`); o saldo só entra ao criar. Toda
  escrita invalida `keys.prepaidCards`, e nunca os ciclos: nada disto entra no resumo, no checklist nem
  nos campos "Conta" (D-048). No celular, fica na barra de baixo (FE-168).
- **Um pré-pago** (`/pre-pagos/:cardId`, FE-166): saldo, situação, recarga cadastrada e os lançamentos por
  mês (`GET …/prepaid-cards/{id}/movements`, 20 por página). "Gastei", "Recarga" e "Conferir saldo" abrem
  pela URL (`PrepaidActionDialog` no `Layout`: `?dialog=gastei`, `recarga` ou `conferir-saldo`, com
  `card=`); "Gastei" também está na lista. O efeito no saldo aparece antes de salvar, e cada aviso tem
  "Desfazer". Toda escrita devolve o cartão, que vai direto para o cache da página e da lista
  (`usePrepaidMovement`); só os lançamentos são buscados de novo. Reenviar o mesmo `id` depois de uma
  resposta perdida corrige o que já foi gravado, sem duplicar. Apagar um ajuste pede confirmação, porque a
  API só cria ajuste com a data de hoje. Arquivado, `viewer` e sem conexão: só leitura.
- **Quem vê um pré-pago** (FE-167, D-049 do backend): na página do cartão, só o dono do espaço liga e desliga
  o acesso de cada pessoa ligada a uma conta (`CardSharing`, `useChangeShare`): o saldo e, à parte, os
  lançamentos. A chave muda na hora e volta se a API recusar. `keys.prepaidShares` fica fora do aparelho,
  como a dos membros. Do outro lado, `SharedPrepaidCards` mostra os cartões em "O que devo", também no app
  reduzido, entre o total e os ciclos e fora da dívida: sem ações, sem o valor da recarga
  (`sharedPrepaidStatus`). Sem cartão nenhum, o bloco não existe; um `404` conta como nenhum.
- **Pessoas** (`/pessoas`, FE-022): a lista lê `GET {ws}/people?include_archived=true`
  (`keys.peopleAll`, abaixo de `keys.people`), "Você" primeiro e sem "Arquivar". O saldo total
  de cada pessoa vem pronto em `balance_cents` (positivo "Te deve", negativo "Você deve", zero
  "Em dia"); a barra sob o valor compara os saldos da lista entre si. Arquivar chama antes
  `DELETE …?dry_run=true`: com `split_rules` abre o bloqueio com as regras (nomes de
  `GET {ws}/split-rules`, links para `/cadastros/divisao`); com `open_balance_cents ≠ 0` a
  confirmação traz o valor e o sentido; senão, a confirmação padrão. Restaurar com
  `409 DUPLICATE_NAME` mostra a mensagem no próprio item. Toda escrita invalida `people`, o
  `GET {ws}` (`people_count`) e `split-rules` (nomes dos participantes). O nome abre o extrato
  (FE-070), inclusive das arquivadas; "Você" não tem.
- **Extrato da pessoa** (`/pessoas/:personId`, FE-070): o saldo total numa frase ("Parceira te deve
  R$ 682,10") e, por ciclo, "Te paga", "Você paga" e o que sobrou, tudo de `GET …/people/{id}/balances`
  (`usePersonBalances`, `keys.personBalances`, abaixo de `keys.people`, então qualquer escrita que
  invalida as pessoas atualiza o extrato). "Mostrar ciclos zerados" fica na URL (`?zerados=1`). Parcela dividida mostra
  "3 de 12" ao lado do nome (FE-133).
  Abrir um ciclo busca `?cycle_id=` (chave própria) e mostra os dois lados da conta (`PersonLedger`,
  FE-127): o que ela te paga (partes e receitas) e o que você paga a ela (a sua parte no que ela pagou
  e as despesas para ela), cada um com o total igual ao da linha. Depois vêm os acertos, as
  transferências e, no fim, o resumo que faz a conta (`PersonCycleSummary`). Um item abre o lançamento (`?dialog=editar&id=…`); o acerto pode ser
  excluído com confirmação, menos em ciclo fechado. "Ver lançamentos" abre o ciclo com
  `?person_id=`. A linha do ciclo diz de onde o saldo veio e para onde passou (FE-084): "Saldo de meses
  anteriores, de" (em itálico enquanto é previsão, e já conta no valor), "já pagou" e "Passou para".
  O valor do ciclo é o combinado (`cycleAmount`, FE-163, D-046): com `Combinado R$ 1.500,00 de R$ 5.000,00`, o
  ciclo mostra R$ 1.500,00, e o resto, "Fica para" o próximo. O total no topo é sempre a dívida inteira.
  O link de uma transferência abre o outro ciclo ali mesmo (`?ciclo=<id>`). Cada bloco só aparece com itens.
- **Extrato em PDF** (FE-137, D-027): "Compartilhar PDF" em tela de toque (`navigator.share`), "Baixar PDF"
  no resto (`deliverFile`, em `src/lib/share-file.ts`), do extrato inteiro ou de um ciclo. É montado no
  aparelho: `statement-pdf/document.ts` decide o que entra (testável sem abrir PDF) e `render.ts` desenha
  com [jsPDF](https://github.com/parallax/jsPDF) e a Hanken Grotesk embutida, num `import()` que só baixa no
  primeiro uso. Quem lê é a outra pessoa: começa com "Oi, Mãe!", diz "De Mãe para Ana" e nunca "deve"
  (FE-181, D-058), e vai sem as notas nem as
  contas dos acertos. Usa os mesmos valores por ciclo da tela, e o resto de um combinado no último ciclo
  vira uma linha na lista de ciclos, que sempre soma o total (FE-163). O símbolo do cabeçalho é
  `src/assets/simbolo-pdf.png`, gerado do ícone por `npm run pwa:assets`. A folha do iPhone só abre logo depois de um toque; se o preparo demorar, o diálogo
  "O PDF está pronto" pede outro.
- **Registrar acerto** (`?dialog=acerto&person=…&cycle=…&direction=…&amount=…`, FE-071, `features/settlements/`):
  montado no `Layout` e aberto com `settlementDialogParams`. O seletor de ciclo junta os que têm
  saldo da pessoa (`usePersonBalances`) e os abertos ou planejados sem saldo (`useRecentCycles`);
  os fechados aparecem desabilitados. `direction` (`paid` ou `received`) e `amount` (centavos) são
  opcionais e já preenchem o formulário (FE-080). A direção ("Recebi de" ou "Paguei a", que envia valor
  negativo) segue o sinal do saldo até ser trocada. "Valor total devido" preenche o campo; "Recebi
  tudo" (ou "Paguei tudo") envia `settle_balance: true` sem valor, e o servidor usa o saldo do
  momento. Passar do saldo é permitido, com o aviso do crédito. `useCreateSettlement` invalida o
  ciclo do acerto e as pessoas. Mudar status ou nome de um ciclo também invalida as pessoas.
- **Regras de divisão** (`/cadastros/divisao`, FE-023): a lista lê
  `GET {ws}/split-rules?include_archived=true` (`keys.splitRulesAll`, abaixo de
  `keys.splitRules`) e mostra cada regra como uma fita cortada na proporção de cada pessoa, com a
  % lida do `ratio` do servidor. A cor de cada pessoa é a mesma em todas as regras (posição na
  lista de pessoas). O formulário (React Hook Form + `useFieldArray` + Zod) espelha as
  validações do BE-041 (% somando 100 com "faltam/sobram X%", ao menos 2 em Igual e
  Proporcional, renda total > 0, "você" obrigatório salvo no Percentual) e manda só o campo do
  método (`toParticipantsIn`). A pré-visualização de R$ 100,00 usa `splitAmount`
  (`src/lib/split.ts`, cópia do algoritmo do BE-045: outros arredondados meio para longe do zero,
  "você" fica com o resto); com a divisão igual à da regra salva, mostra o
  `GET …/{id}/preview` do servidor. Editar participantes, rendas, % ou método mostra o `usage`
  (BE-042), quando houver, e sempre a caixa `reapply_to_open_cycles`; mudar só o nome, não. Com
  reaplicação, o toast diz quantos lançamentos mudaram e invalida ciclos, lançamentos e pessoas.
  Arquivar recusado com `rule_in_use` lista parcelamentos e recorrentes com links.
  `?editar=<id>` abre a regra no formulário (é o link do bloqueio de pessoas).
- **Configurações do espaço** (`/configuracoes`, seção Espaço, FE-025): lê `GET {ws}` (nome,
  moeda e `role`). Só o `owner` edita o nome (1 a 80); `editor` e `viewer` veem o campo
  desabilitado, com o papel ao lado. Moeda "Real brasileiro (BRL)" sempre desabilitada ("outras
  moedas em breve"). `PATCH {ws}` manda só `{ name }`, nunca `currency`, e invalida
  `keys.workspace(ws)` e `keys.me`; um `403` vira "você não tem mais permissão".
- **Valores das parcelas** (FE-100, `features/installments/lib/plan-math.ts`): as mesmas contas do
  backend (BE-130, D-010 de lá). Com o total, cada parcela é o total ÷ quantidade para baixo e a
  primeira leva a diferença: "1ª de R$ 33,34 + 2 de R$ 33,33 = R$ 100,00". "A primeira parcela é
  diferente" abre um campo, e as outras dividem o resto; quando não fecha, o formulário mostra a
  mesma sugestão da API com um botão para usá-la. Na edição, parcela e primeira vão sempre juntas no
  `PATCH`, porque a primeira sozinha faria o servidor redividir o total. O detalhe mostra o valor em
  cada canhoto, menos no de ciclo fechado, cujo lançamento não muda com o plano. Plano de antes do
  M9 (`first_installment_amount_cents` nulo) continua com todas iguais.
- **Rateio da divisão** (`src/lib/split.ts`, FE-101): cópia do `splitAmount` do backend, para a prévia
  bater ao centavo com o que ele grava. A diferença de arredondamento fica com "eu", menos quando eu
  tenho 0% ou a sobra teria sinal contrário ao do valor: aí ela vai para as outras pessoas, 1 centavo
  de cada, da maior parte para a menor (BE-131, D-011 do backend). A tabela
  `src/lib/__tests__/split-cases.json` é cópia da de lá: mudou lá, copie de novo.
- **Lista de ciclos** (`/ciclos`, FE-030): `useCycleList` pede `GET {ws}/cycles?limit=24` e
  "Carregar mais" pede a página seguinte com `to` = mês anterior ao último exibido (o BE-050 não
  tem cursor). O saldo projetado de cada linha vem de `GET …/summary` (`useCycleSummary`), só
  quando a linha aparece na tela (`useSeen`, com `IntersectionObserver`). O ciclo atual tem um
  filete teal (`highlight` do `DataTable`). "Editar" (só `editor`) abre um diálogo com nome, datas
  e notas e manda no `PATCH` só o que mudou; em ciclo fechado as datas ficam travadas e nunca vão.
  Trocar o início leva o fim à véspera do salário seguinte e atualiza o nome automático, até o
  usuário mexer no fim ou no nome (FE-118). Com datas novas, o diálogo avisa que os vencimentos
  pendentes são recalculados, e o toast diz quantos mudaram (`due_dates_updated`, BE-156).
  `CYCLE_OVERLAP` marca os dois campos de data; `transactions_outside_range > 0` mostra um aviso
  com link para os lançamentos do ciclo. "Novo ciclo" (só `editor`) abre o diálogo de FE-031. O
  menu de cada linha (só `editor`) tem "Editar" e a ação de status de FE-032.
- **Novo ciclo** (FE-031): diálogo montado no `Layout`, aberto de qualquer tela por
  `?dialog=novo-ciclo` (com `&mes=YYYY-MM` vem com o mês escolhido). Os padrões ficam em
  `features/cycles/lib/cycle-defaults.ts`, do dia do salário à véspera do seguinte: mês
  seguinte ao de maior `reference_month`, início no dia seguinte ao fim do ciclo anterior (sem
  anterior, dia 1; mês que pula outros leva o início junto), fim na véspera do mesmo dia no mês
  seguinte (dia 30 volta a ser 30 depois de fevereiro), rótulo por `defaultLabel` até o usuário editar o nome. O `POST`
  leva os valores explícitos. "Tornar atual" com ciclo aberto avisa que ele será fechado e manda
  `close_current: true`; `OPEN_CYCLE_EXISTS` oferece "Fechar o atual e abrir este". O aviso final
  conta os recorrentes, as parcelas e os saldos trazidos de ciclos fechados (`generated.carryovers`).
- **Status do ciclo** (FE-032): `CycleStatusDialog` (`features/cycles/components/`) faz as três
  confirmações, usadas pelo menu de cada linha de `/ciclos` e pela faixa de ciclo fechado. Atual →
  "Fechar ciclo"; planejado futuro → "Tornar atual" (`POST …/open { close_current: true }`, avisando
  que o atual será fechado); reaberto → "Fechar de novo"; fechado → "Reabrir". Fechar chama antes
  `POST …/close?dry_run=true` e mostra dois blocos (FE-082, `ClosePreview`): "Passa para
  jan-fev-27", com os `carryovers` (saldo das pessoas e resto das faturas pagas em parte), e "Fica
  pendente em dez-26-jan-27", com os `pending_items`. Bloco vazio não aparece; sem próximo ciclo,
  avisa que os valores entram quando ele for criado. Com fatura na lista, explica que o resto da
  paga em parte passa e a sem pagamento não (FE-085). "Tornar atual" confere o ciclo atual do mesmo
  jeito. Reabrir avisa que os saldos voltam; em `carryover_in_closed_cycle`, o diálogo fica aberto
  com o link "Reabra dez-26-jan-27 primeiro". As três invalidam `keys.cycles` (lista, seletor e os
  ciclos afetados, inclusive o que recebe os saldos), `keys.workspace` e `keys.people`.
- **Painel do ciclo** (`/ciclos/:cycleId`, `features/dashboard/`): título com o rótulo e o
  período, e as seções do painel. **Resumo do mês** (FE-040, `SummaryCards`): a conta "A receber −
  A pagar = Saldo projetado" numa faixa só, com o saldo maior e em verde (≥ 0) ou vermelho com
  sinal e texto acessível ("Saldo projetado negativo: …"); abaixo, os totais do ciclo, quanto passa do
  combinado e fica para o próximo (FE-146, `deferred_income_cents`: não está nas receitas) e "N de M
  itens pagos" num `<progress>`. Lê `GET …/summary` (`useCycleSummary`, `keys.summary`), então
  atualiza com o `invalidateCycle` de qualquer escrita do ciclo.
- **Checklist** (FE-041, `features/dashboard/components/Checklist.tsx`): Despesas e Receitas do
  `GET …/checklist` (pendentes primeiro), com "Falta pagar/receber" no topo de cada coluna (bate
  com o resumo). A caixa usa `useSettleItem`, que escolhe o endpoint pelo `item_kind` (fatura →
  `statements/{id}/settle`; conta ou receita → `transactions/{id}/settle`), muda na hora em todas
  as listas do checklist do ciclo, volta se a API falhar e no fim chama `invalidateCycle`. O
  aviso tem "Desfazer" por 5 s, que volta ao estado anterior exato (inclusive o valor pago de uma
  fatura): `useSettleToggle`, o mesmo da lista de lançamentos. A fatura tem três estados, `open`,
  `partial` e `paid` (FE-085). Paga em parte, a caixa fica no intermediário, a linha mostra o que
  falta e o que já foi pago, e marcar completa o pagamento. "Pagar outro valor" (menu da linha
  e clique direito) pede o total pago até agora, porque `settled_amount_cents` substitui o que havia; zerar
  apaga o pagamento. Desmarcar uma fatura paga pede confirmação. O que veio da fatura anterior ou
  passou para a próxima aparece na linha.
  "Fechar fatura", no mesmo menu e no cabeçalho do cartão em Lançamentos (FE-162, `CloseStatementDialog` e
  `useCloseStatement`, D-044 do backend), grava a data e o valor em que ela fechou de verdade. O valor real vale
  em todas as contas do ciclo, e a diferença para os lançamentos só aparece escrita, sem virar lançamento. Ao
  trocar a data, `close-preview` lista as compras do lado errado do fechamento, já marcadas para mudar de fatura.
  Fechar não paga. "Corrigir fechamento" abre com o que foi salvo, "Reabrir fatura" volta à soma dos
  lançamentos, e as duas valem também para a fatura paga. "Desfazer" só aparece se nenhuma compra mudou de
  fatura, porque reabrir não as traz de volta. Fechada, "Ajustar data" só muda o vencimento.
  "Ajustar data", no menu de cada fatura, conta, salário ou empréstimo pendente, muda a data só
  neste ciclo (FE-119, `AdjustDatesDialog` e `useAdjustDates`): `PATCH statements/{id}`, com
  fechamento e vencimento (BE-157), ou `PATCH transactions/{id}` (BE-158). A linha mostra "data
  ajustada" (`custom_dates`), e o diálogo volta à data do cadastro com `custom_dates: false`.
  "Mudar valor neste ciclo", no menu de um recorrente pendente (FE-132, `AdjustAmountDialog`), muda o
  valor e, se for dividido, as partes. A linha mostra "valor ajustado" (`custom_amount`), editar o
  cadastro não apaga o ajuste (D-022), e `custom_amount: false` volta ao cadastro.
  O nome abre a tela do item (`itemHref`, FE-169): a fatura, os lançamentos do cartão; a pessoa, o
  extrato; a parcela, a página do parcelamento; o recorrente, `/cadastros/recorrentes?editar=<id>`, que
  abre o formulário e destaca a linha (arquivado ou para `viewer`, só a linha). O avulso não é link.
  Vencido usa a data de hoje no fuso do usuário (`todayIn`) e escreve "vencido". No `receivable`
  (valor a receber de uma pessoa) o nome abre o extrato e a caixa abre "Registrar acerto" (FE-071)
  com pessoa e ciclo; já acertado, ela fica marcada e desabilitada (o acerto se exclui no extrato).
  O `payable` (FE-080, o que eu devo a alguém) entra nas despesas como "Pagar a Mãe", e a caixa abre
  o acerto em "Paguei a", com o valor. Os totais somam `pending_cents`; quando ele difere do valor, a
  linha diz "faltam R$ 60,00 de R$ 100,00". `item_kind` desconhecido vira uma linha só de leitura.
  "Só pendentes" fica na URL (`?pendentes=1`). Ciclo fechado ou `viewer`: caixas desabilitadas.
- **Orçamentos no painel** (FE-091, `features/budgets/components/CycleBudgets.tsx`): lê
  `GET …/cycles/{id}/budgets` (`useCycleBudgets`, `keys.cycleBudgets`, abaixo do ciclo) e mostra
  até 5 categorias na ordem da API (passou, perto, tranquilo), com "Ver todos" no lugar. A
  `BudgetBar` é `role="meter"` com os valores por extenso; passou do limite, ela enche e um corte
  mostra onde o limite estava. O estado vem em ícone, texto e cor. A linha abre os lançamentos da
  categoria. Sem limites, só quem pode editar vê o atalho para o cadastro. Ao salvar um lançamento
  (novo ou editado), `useBudgetWatch` compara o cache de antes com a consulta refeita, e o aviso de
  sucesso ganha "Comer fora passou do limite em R$ 40,00" só na vez em que passou.
- **Gastos por categoria** (FE-042, `features/dashboard/components/CategoryCharts.tsx`): lê
  `GET …/category-totals` (`useCategoryTotals`, `keys.categoryTotals`, abaixo do ciclo) e desenha
  pizza ou barras com Recharts, na cor de cada categoria. O Recharts só é baixado quando o gráfico
  aparece (`lazy`). Alternadores Total | Só meu (`share`, "Só meu" mostra `my_amount_cents`),
  Categoria | Agrupar subcategorias (`group_by`) e Pizza | Barras ficam na URL
  (`?share=mine&group_by=parent&chart=bars`). Na pizza, a fatia "Saldo positivo" (cinza listrado,
  para não se confundir com o cinza liso de "Sem categoria") só aparece com saldo > 0 e no modo
  Total; os ângulos saem dos valores, porque o saldo não entra no `total_cents`. A tabela ao lado
  (chip, valor, %, total no rodapé) é a alternativa acessível ao gráfico, e cada categoria leva a
  `/ciclos/:id/lancamentos?category_id=…` (`none` para "Sem categoria"). Categoria negativa por
  estorno fica só na tabela, com "–" no lugar do %, e as outras dividem a soma das positivas, como na
  pizza (`lib/category-shares.ts`). No modo Total, `CategoryReconciliation` mostra a conta entre esse
  total e as despesas do "Resumo do mês" (`reconciliation`, FE-147): contas com pessoas, resto de fatura,
  diferença das faturas fechadas (FE-162), aportes e reservado, só as parcelas diferentes de zero. No modo Só meu, uma frase no lugar.
- **Contas por pessoa, no painel** (FE-043, `features/dashboard/components/PeopleReceivables.tsx`): lê
  `GET …/people-balances` (`useCyclePeopleBalances`) e mostra um cartão por pessoa com movimento no
  ciclo ou saldo anterior, na ordem do servidor. O saldo do ciclo e o "De ciclos anteriores" (só
  quando ≠ 0) ficam separados; negativo vira "Você deve", com o botão "Pagar" (FE-080).
  "Registrar acerto" abre o diálogo do
  FE-071 com pessoa e ciclo: desabilitado em ciclo fechado, trocado por uma dica em pessoa
  arquivada e ausente para `viewer`. Sem ninguém, a seção não aparece. Como o saldo anterior
  depende de outros ciclos, `invalidateCycle` refaz os saldos por pessoa de todos.
  O cartão lista só as parcelas diferentes de zero (`balanceLines`, em `features/people/balance.ts`,
  usada também pelo extrato), e elas somam o valor em destaque: saldo do ciclo mais o previsto, como
  no checklist (FE-084). O previsto sai de "De ciclos anteriores", para não contar duas vezes. O nome
  do outro ciclo vem do extrato da pessoa (`linkedCycles`), buscado só quando há valor de outro
  ciclo; com mais de uma origem, o texto fica "Veio de ciclos anteriores".
- **Combinar valor** (`?dialog=combinar&person=…&cycle=…`, FE-083, `AgreementDialog`): quanto a
  pessoa vai pagar no ciclo (`PUT`/`DELETE …/cycles/{id}/people/{personId}/agreement`). Enquanto se
  digita, `agreementEffect` (a mesma conta do BE-114) escreve quanto conta neste ciclo e quanto fica
  previsto para o próximo não fechado, inclusive o que já veio previsto de antes (FE-145, D-029 do
  backend). "Tudo" remove o combinado. O valor é o total do ciclo, com o
  que já foi pago. No cartão, "Combinado R$ 1.400,00 de R$ 2.300,00" tem "Editar" e "Remover" (com
  "Desfazer"), e "Registrar acerto" já vem com o que falta do combinado, também pelo checklist. Não
  aparece com saldo zero ou negativo, em ciclo fechado nem para `viewer`.
- **Lançamentos do ciclo** (FE-050, `/ciclos/:cycleId/lancamentos`, `features/transactions/`):
  visão "Por conta" (padrão; `groupTransactions` ordena por `sort_order` e põe "Sem conta" no fim)
  ou "Lista" (`?view=lista`, tudo por data com a conta em cada linha). O total de cada grupo e o
  rodapé vêm de `totals` e `totals.by_account` do `GET …/transactions`, nunca da soma da página.
  Receita e despesa nunca se somam (FE-086, `FlowTotal`): com as duas, "Entrou … · Saiu …"; com uma
  só, o valor (receita com `+`). "Total | Só meu" (`?share=mine`, como nos gráficos do painel) troca
  os totais para a minha parte.
  Cartões mostram a fatura de `GET …/cycles/{id}/statements` (vencimento, "Em aberto",
  "Paga em parte" ou "Paga", e Pagar ou Completar). O resto da fatura anterior não é lançamento: tem
  uma linha própria e soma no total do grupo, menos em "Só meu" ou com filtro que
  esconde compras (FE-085). A diferença de uma fatura fechada segue a mesma regra (FE-162). Filtros na URL com os nomes da API (`account_id` e `category_id` repetidos, `type`, `person_id`, `installments`, `pending_only`, `q` com 300 ms de
  espera); no celular, ficam atrás do botão "Filtros". Páginas pelo `next_cursor`
  (`useInfiniteQuery`, "Carregar mais", sem repetir `id`). A linha abre a edição por
  `?dialog=editar&id=…` (FE-053).
- **Editor de divisão** (FE-052, `features/split-rules/components/SplitEditor.tsx`): "Só meu",
  "Usar regra" (prévia local com `splitAmount` e, 300 ms depois do último valor, a do servidor,
  `GET …/split-rules/{id}/preview`) ou "Manual" (pessoas com valor em R$ ou %, "eu" com o resto,
  "Tudo de [pessoa]"). O editor guarda um `SplitState`; o formulário converte com
  `toSplitBody(state, valor, 'create' | 'edit')` (`{}`, `{ split_rule_id }` ou `{ shares }`; na
  edição, "Só meu" é `{ split_rule_id: null, shares: [] }`) e bloqueia o salvar com
  `splitError`. Valores manuais são digitados positivos e saem com o sinal do lançamento
  (estorno). "Tudo de [pessoa]" é uma linha manual de 100%, sem criar regra. O mesmo editor vale na
  compra parcelada (as partes são de cada parcela, D-021) e nos recorrentes (FE-128). A última regra por categoria fica em
  `readPreference('split-by-category')` (`rememberRule`/`applySuggestion`), que o logout apaga.
- **"É recorrente?"** (FE-129, `features/recurring/components/RecurringDialog.tsx`): do lançamento
  novo, abre `?dialog=recorrente` com o que já foi digitado, inclusive a divisão manual. O rascunho
  vai no estado da navegação, não na URL. Não aparece em estorno nem em conta paga por outra pessoa.
- **Novo lançamento** (FE-051, `features/transactions/components/TransactionDialog.tsx`): aberto
  pelo "+ Lançamento" do cabeçalho com `?dialog=lancamento`, no ciclo selecionado. Campos na
  ordem do Tab (tipo, data, conta, descrição, categoria com `CF` + Enter, valor com expressão e
  Enter salvando, ciclo, divisão e "Mais opções"). O ciclo vem de `GET …/cycles/suggest`
  (`useCycleSuggestion`, 300 ms) até o usuário escolher outro, com o motivo quando a compra passa
  do fechamento do cartão e "Criar ciclo" (`?dialog=novo-ciclo&mes=…`) quando não há ciclo.
  "Salvar e lançar outro" (Ctrl/Cmd + Enter) mantém data, conta, categoria, ciclo e divisão
  (FE-170, com o editor aberto) e limpa o resto. "Já pago" começa desmarcado (FE-187, D-060). Cartão esconde "Já pago"; receita esconde "Dividir" e "É estorno".
  O `id` do corpo é gerado uma vez por rascunho (reenvio não duplica). A última conta fica em
  `readPreference('last-account:<userId>')`, que o logout apaga.
- **Quem pagou** (FE-081, em "Mais opções" do mesmo formulário): em despesa sem parcela nem
  recorrência, "Quem pagou" troca "Eu" por uma pessoa (`paid_by_person_id`). Conta e "Já pago"
  somem (o corpo vai sem os dois) e a `DebtSentence` diz "Você vai dever R$ X a Fulano", com a
  minha parte da divisão (`useSplitParts`, o mesmo cálculo do editor). Só quem pagou e eu podem ter
  parte: o `SplitEditor` recebe `payer`, e uma regra com terceiro bloqueia o salvar
  (`thirdParties`). Na lista, a linha mostra "pago por Fulano" com o selo só leitura.
- **Editar e excluir lançamento** (FE-053, mesmo `TransactionDialog`): a linha da lista abre
  `?dialog=editar&id=…`, que busca `GET /transactions/:id` e reaproveita o formulário de FE-051.
  O `PATCH` leva só os campos alterados (sem alteração, o diálogo fecha). Parcela de plano trava
  tudo menos data e observações e não pode ser excluída; recorrente avisa e aponta para
  `/cadastros/recorrentes`. Excluir pede confirmação e o toast oferece "Desfazer"
  (`POST …/restore`). Mudar de ciclo invalida o ciclo de origem e o de destino.
- **Marcar lançamento como pago** (FE-054, `features/transactions/components/SettleBadge.tsx`):
  fora de cartão (inclusive sem conta), a linha tem o selo "Pendente"/"Pago" ("Recebido" em
  receita, `aria-pressed`) com o vencimento, em vermelho quando venceu. Reaproveita o
  `useSettleItem` do checklist: o otimista vale também nas páginas da lista e no detalhe, erro
  reverte e o toast tem "Desfazer". Em cartão não há selo (a coluna fica vazia para alinhar os
  blocos); ciclo fechado ou `viewer` deixam o selo só leitura.
- **Tela inteira** (FE-151): sem a barra do navegador, o app cuida do que ela fazia.
  - Nada fixo na borda sem `--safe-top`, `--safe-right`, `--safe-bottom` ou `--safe-left` (`src/app/safe-area.css`),
    e não o `env()` direto: a faixa de servidor fora do ar e o teclado mudam essas variáveis. Para testar no
    computador, troque as `--inset-*`.
  - Tela que não está no menu tem um `BackLink` com a tela mãe. Ele volta no histórico quando a anterior é do app
    (`src/lib/history-trail.ts`).
  - Diálogo novo fica na URL, para o gesto de voltar o fechar. Os painéis dos cadastros, que não ficam, usam
    `BackCloses`.
  - Com o teclado aberto, o `html` ganha `data-keyboard`: a barra inferior some, e o botão de enviar fica à vista
    nos diálogos. A tecla de confirmar leva ao próximo campo do formulário (`src/app/keyboard.ts`); para outra
    tecla, defina `enterKeyHint` no campo.
  - Arquivo sai sempre por `deliverFile`, nunca por `saveFile` direto: no iPhone em tela cheia, um download comum
    abre uma visualização sem volta.
  - `isStandalone()` e `useStandalone()` dizem se o app foi aberto pelo ícone.
- **Dados em dia** (FE-152): ao voltar para o app, o que está na tela e tem mais de 30 s é buscado de novo, sem
  apagar o que já aparece. Quem puxa a tela para baixo (`PullToRefresh`) ou toca em "Atualizar" no menu busca tudo.
  - Erro de tela inteira usa `isLoadingError`, não `isError`: uma falha ao voltar não pode trocar os dados por um
    aviso. A exceção é o 404 da página de um item.
  - Formulário guarda os valores do momento em que abriu (`useState(current)`) ou usa `keepDirtyValues`. Sem isso, a
    busca ao voltar apagaria o que a pessoa digitou.
  - "Hoje" na tela vem de `useToday()`, que muda sozinho à meia-noite e então busca tudo de novo. `todayIn` fica para
    o valor inicial de um formulário.
- **App guardado no aparelho** (FE-153): o service worker (`src/sw.ts`) guarda todas as telas na primeira visita,
  e os arquivos do PDF no primeiro uso.
  - **Nenhuma resposta da API passa por ele.** Não crie rota para `/v1` nem para outra origem: o e2e confere que só
    há arquivos do app guardados.
  - A versão nova espera "Atualizar" (`UpdatePrompt`) ou a volta do segundo plano sem nada pela metade
    (`src/app/app-update.ts`). Conta como pela metade um diálogo aberto ou um `<form>` em que a pessoa mexeu.
  - Só existe no build, e não com `VITE_USE_MOCKS=true`. Para testar: `npm run build && npm run preview`.
- **Convite para instalar** (FE-154): `src/lib/install.ts` guarda a oferta do navegador antes do React e diz o que dá
  para fazer em cada aparelho (`useInstall()`). O caminho fica em Configurações, em "App no celular". O convite no
  painel aparece no celular, a partir do terceiro dia de uso, e volta uma vez, 30 dias depois de dispensado
  (`features/dashboard/lib/install-invite.ts`). Os nomes dos botões do iPhone são os do
  [manual da Apple](https://support.apple.com/pt-br/guide/iphone/iphea86e5236/ios); confira a cada iOS novo.
- **Dados sem conexão** (FE-156, D-042): no app instalado, as respostas já vistas ficam no IndexedDB por até 7 dias, uma
  cópia por pessoa e espaço (`src/features/offline/`). Ao abrir, `keepOnly` tira o das contas que o servidor diz que não
  estão mais logadas (FE-172).
  - **Consulta nova precisa de uma decisão** em `src/api/persisted.ts`: a lista é do que entra. O
    `persisted.test.ts` não compila sem a linha da chave nova. Token, senha, e-mail, agentes, membros, histórico e
    resultado de busca nunca entram.
  - Sem resposta do servidor em 3 s, ou sem rede, a sessão abre pelo aparelho e se confirma quando ele volta. Tudo é
    apagado por `clearSaved(conta)` no fim da sessão dela, e por `clearSaved()` ao sair de todas ou desligar a opção em
    Configurações.
  - Sem conexão, no app instalado, `useCan('editor')` é falso: os botões de mudar somem e a faixa do topo diz de
    quando são os dados. Com um formulário aberto, espera a pessoa terminar. Use `evenOffline` para o que não depende
    disso.
  - Cada versão do app começa com o aparelho vazio, para um formato antigo nunca ser lido.
- **Lançar sem conexão** (FE-157, D-043): `features/transactions/lib/outbox.ts` (a fila, no IndexedDB
  `tudo-acertado-envios`) e `outbox-sync.ts` (o envio, que roda na página e em uma janela por vez).
  - O `id` nasce com o formulário e vai em toda tentativa: `409 DUPLICATE_ID` quer dizer que já estava gravado.
  - O servidor confere as regras antes do `id`. Por isso, uma recusa na fila só vira "Precisa de revisão" depois de um
    `GET` mostrar que o lançamento não existe. Corrigido na fila e já gravado, a correção vai por `PATCH`.
  - Sem rede, `401`, `408`, `429` e `5xx` param o envio e tentam depois (15 s, 30 s, 1 min, 5 min, ou o `Retry-After`).
  - Uma sessão aberta pelos dados do aparelho (`unconfirmed`) não envia nada até o servidor dizer de quem ela é.
  - `KeepFormData` busca com antecedência os cadastros que o formulário usa.
- **Notificações** (FE-158): `src/features/notifications/`. O servidor manda os lembretes; o app registra o aparelho,
  em Configurações, e o service worker mostra o que chega.
  - `Notification.requestPermission()` vem antes de qualquer espera no toque: no iPhone, uma chamada à API no meio
    gastaria o toque. A chave pública já está carregada quando o interruptor aparece.
  - O service worker **sempre** mostra algo a cada mensagem, até com conteúdo inválido (`src/lib/push-message.ts`): a
    Apple corta a permissão de quem recebe e não mostra.
  - O toque só abre endereço do próprio app, na janela aberta, e não tira a pessoa de um formulário mexido. O
    `?espaco=` do endereço troca de espaço em `WorkspaceBoundary`, porque no iPhone ele abre sem o service worker.
  - Cada abertura registra o aparelho de novo, em silêncio (`syncDevice`). Sair o cancela (`releaseDevice`).
  - **Várias contas** (FE-174): o registro do navegador é um só, e cada conta liga as suas (`gastos:push-devices`). Ele
    só é cancelado quando a última desliga ou sai; quem perdeu a sessão sai da lista na abertura seguinte. O
    `?conta=` do endereço troca de conta em `AccountBoundary`, antes do `?espaco=`. Nenhuma tela usa `conta` para
    outra coisa: a conta bancária de um lançamento novo vai em `?onde=`. O número no ícone é o da conta
    aberta.
  - A permissão e o recebimento de verdade só dá para conferir em um aparelho, com o app publicado.
- **Número no ícone** (FE-159): `useAppBadge()` põe no ícone o que vence hoje ou está atrasado, somando os espaços da
  pessoa, como o lembrete. A conta é do servidor (`GET {ws}/due-items`); o app não a refaz.
  - Só com as notificações ligadas neste aparelho e a opção "Número no ícone". Sem conexão, fica o último.
  - `DueNotice`, no painel, explica o número: uma linha para o ciclo, que leva ao checklist com `?vencidas=1`, e
    outras para o que está em outro ciclo ou espaço.
  - Com o app fechado, o número vem no lembrete. O service worker respeita a opção; no iPhone 18.4 em diante quem o
    põe é o sistema, sem consultar o app, e com a opção desligada ele some na próxima abertura.
- **Chaves de acesso** (FE-160): `src/features/passkeys/`, com `@simplewebauthn/browser`, na mesma versão principal do
  servidor.
  - O desafio é buscado ao abrir `/entrar` e trocado a cada 4 minutos: a janela do sistema precisa abrir logo depois do
    toque. O botão e a sugestão no campo de e-mail usam o mesmo, porque só um fica aberto por vez.
  - Cancelar não é erro (`wasDismissed`). Toda recusa do servidor é igual, então o app nunca pede ao aparelho para
    esconder a chave: ela pode estar boa, e só o desafio ter vencido.
  - O limite de tentativas da chave é outro no servidor: não bloqueia a senha.
  - Nada da chave fica no aparelho pelo app nem vai para o log. O convite aparece uma vez por aparelho, e a marca disso é
    a única preferência que sobrevive ao Sair (`PASSKEY_INVITE_SEEN`).
  - Para testar sem biometria: DevTools do Chrome, aba WebAuthn, "Enable virtual authenticator environment".
- **Atalhos e "Compartilhar"** (FE-155, só no Android): segurar o ícone mostra os `shortcuts` do manifesto, e o app
  aparece no "Compartilhar" de outros apps (`share_target`). `/?dialog=lancamento` e `/ir/lancamentos` acham o ciclo
  atual sozinhos (`HomeRedirect`). O texto recebido chega em `/compartilhar`, sai do endereço na hora e segue pelo estado
  da navegação até o lançamento novo; nada é salvo sem a pessoa confirmar. Quem lê o texto é
  `transactions/lib/parse-shared.ts`: usa o primeiro valor com `R$` e, na dúvida (`R$ 45.90`), deixa o campo vazio.
  O Android só relê o manifesto de vez em quando: atalho novo pode levar um dia para aparecer em quem já instalou.
- **Sem zoom no celular** (FE-134, D-023): em tela de toque, a pinça, o toque duplo e o zoom
  automático do iPhone ao focar um campo ficam desligados. São três peças: o `viewport` do
  `index.html` (Android), `src/app/touch.css` (`touch-action` e campos com pelo menos 16px) e
  `src/app/prevent-zoom.ts` (pinça no Safari). Quem precisa ampliar usa o zoom do sistema. No
  computador nada muda. No celular, os avisos (`Toaster`) ficam acima da barra de navegação, para
  não bloquear o menu.
- **Textos** só em `src/i18n/`, com o helper `t('chave')` tipado (chave errada não compila).
  `t(chave, { nome })` troca os `{nome}` do texto. Sem biblioteca de i18n no MVP. Os de uma tela ficam em
  `pt-BR/<módulo>.ts`, com o nome da pasta em `src/features/`; o que é de todos, em `pt-BR/common.ts`
  (FE-184). Módulo novo entra também no `pt-BR.ts`, que só junta os arquivos.
- **`fetch` direto é proibido** fora de `src/api/` (regra `no-restricted-globals` do ESLint):
  toda chamada passa pelo cliente HTTP (FE-002).
- **Cliente HTTP** (`src/api/client.ts`): `api.get/post/patch/put/delete`. Manda o Bearer da
  sessão, `credentials: 'include'` só em `/v1/auth/*` e `X-Requested-With: fetch` no refresh e
  no logout. Um `401 TOKEN_EXPIRED` renova a sessão uma vez (um refresh só para várias
  requisições ao mesmo tempo) e repete a requisição. A sessão (FE-003) se liga ao cliente com
  `registerSession`.
- **Sessão** (`src/features/auth/`): o access token fica só em memória, dentro do store
  (`session-store.ts`), nunca em `localStorage`/`sessionStorage`; o refresh é o cookie `HttpOnly`
  do backend. Ao abrir, o app chama `POST /v1/auth/refresh` e `GET /v1/me`; renova 60 s antes do
  vencimento; avisa as outras abas de login e logout por `BroadcastChannel('session')` (ou pelo
  evento `storage`, só com o id da conta e um carimbo de tempo). `useSession()` expõe `user`, `workspaceId`,
  `role`, `status`, `login()` e `logout()`. Rotas logadas ficam sob `RequireAuth`
  (anônimo → `/entrar?next=…`, com `next` validado como caminho interno) e `/entrar`/`/cadastro`
  sob `RequireAnonymous`. Botões de escrita usam `<Can role="editor">` ou `useCan('editor')`.
  **Várias contas** (FE-172, D-052): a conta da aba fica em `account-choice.ts` (só o id), e toda
  renovação manda o `user_id` dela. `switchAccount(id)` renova e confere a outra conta antes de
  soltar a atual. `generation` muda a cada troca: resposta ou renovação que chega atrasada é
  descartada, e o cliente HTTP nunca repete com o token de uma conta o pedido de outra. `readPreference`
  e `writePreference` são da conta aberta; só o que está em `DEVICE_KEYS` (`src/lib/storage.ts`) é do
  aparelho. **Preferência nova é da pessoa** até entrar nessa lista. As mensagens entre abas levam o id:
  sair de uma conta não mexe na aba que está em outra.
  **Trocar de conta** (FE-173): menu da inicial (`UserMenu`), com a lista de `useDeviceAccounts()`. A troca passa por
  `/trocar-conta/:userId?next=` (`SwitchAccountPage`), fora do `Layout` e dos guardas; use `useOpenAccount()`, que
  pergunta antes de perder um formulário. `/entrar` começa por "Continuar como" quando há contas logadas, e
  `/entrar?adicionar=1` (`addAccountPath()`) abre com uma conta aberta, sem encerrá-la. `next` só passa de uma conta
  para outra se servir a qualquer uma (`portableNext`): convite e pedido de agente.
  **Sair sem conexão** (`pending-logout.ts`, FE-102): se o `logout` falha por rede, `429` ou `5xx`
  (ou não responde em 5 s), fica a marca `gastos:pending-logout`, uma por conta e só com o id. Com ela o app
  não renova a sessão dessa conta ao abrir: tenta sair primeiro, e de novo no evento `online` e antes de um
  login. Entrar com a mesma conta apaga a marca. Todo pedido que cria sessão passa por `signInOverPending`, para uma
  saída atrasada não apagar o cookie novo, nem entre abas (Web Locks).
  **Servidor fora do ar** (FE-103): só `401` quer dizer "sem sessão". Rede, tempo esgotado (8 s),
  `429` e `5xx` ao abrir deixam `status: 'unavailable'`, e os guardas mostram a tela de
  indisponível sem mudar a URL. O store tenta de novo em 2, 5, 10 e 30 s (e daí a cada 30 s), no
  evento `online` e no botão (`retry()`). Durante o uso, access token vencido com o servidor fora
  do ar liga `serverDown`: aparece a faixa no topo, a sessão e os formulários abertos continuam, e
  na volta as consultas com erro são refeitas.
  Nos mocks, o usuário começa logado; o logout mockado desliga o refresh até recarregar a página.
- **Telas de erro** (`src/app/ErrorBoundary.tsx`, FE-104): `errorElement` em dois níveis, nos filhos
  do `Layout` (o menu continua) e na raiz (tela inteira). Todo erro que chega lá passa por
  `reportError()`. Chunk que não carrega (versão antiga depois de um deploy) recarrega a página
  sozinho, no máximo uma vez a cada 30 s (`chunk-reload.ts`); depois disso mostra "Há uma versão
  nova do app". Sem internet, espera a conexão voltar.
- **Moldura** (`src/app/Layout.tsx`, FE-004): menu lateral no computador e barra inferior no
  celular (Painel, Lançamentos, Prestações, Pré-pagos e "Mais", FE-168). "Mais" é o menu lateral
  sem os itens da barra, na mesma ordem. O ciclo selecionado vem da URL
  (`/ciclos/:cycleId/…`); nas telas sem ciclo fica o último aberto, ou o atual. Trocar de ciclo
  mantém a sub-tela. As telas leem o ciclo com `useSelectedCycle()` e desabilitam botões de
  escrita com `useCanWriteCycle()` (papel `editor` e ciclo não fechado). O selo de cada ciclo
  vem de `cycleBadge()` (`src/lib/cycles.ts`). `/` lê `open_cycle_id` de `GET {ws}` e
  redireciona.
- **Telas por rota** (`src/app/routes.tsx`, #42): cada página entra com `lazy` do React Router
  (helper `page()`) e vira um chunk próprio; os gráficos (Recharts) já eram carregados sob demanda
  pelo painel. Enquanto o chunk da próxima tela chega, uma barra fina corre no rodapé do
  cabeçalho e o `main` fica `aria-busy`; no primeiro acesso direto a uma URL aparece o
  `RouteFallback`. Página nova entra do mesmo jeito, para o build seguir sem o aviso de 500 kB.
- **Erros** (`src/api/errors.ts`): toda falha vira `ApiError { status, code, message, details,
requestId, retryAfter }`. `errorMessage(e)` traduz pelo `details[0].issue`, depois pelo
  `code`, depois usa o `message` do servidor; `applyFieldErrors(e, setError)` liga os erros por
  campo ao formulário. As tabelas de mensagens ficam em `apiErrors` em `pt-BR/common.ts`.
- **Cache** (`src/api/keys.ts`): toda chave do workspace começa por `['ws', ws]`.
  `invalidateCycle(qc, ws, cycleId)` invalida tudo do ciclo, as listas de lançamentos e, nos
  outros ciclos, resumo, checklist, faturas e saldos por pessoa, porque a dívida e o resto da
  fatura passam de um ciclo para o seguinte. O `QueryClient` não repete erros 4xx.
- **Dinheiro** (`src/lib/money.ts`, FE-005): sempre centavos inteiros. Texto só com
  `formatMoney`/`percent` na exibição e `parseMoney`/`evalMoneyExpression` na entrada, que devolvem
  `{ ok, cents }` ou `{ ok: false, error }` (mensagem em `moneyErrorMessage`), nunca `NaN`. A
  expressão (`=3367,51/12`) é calculada com frações exatas em `BigInt`, sem `eval`, e arredondada
  ao centavo só no final, meio para longe do zero.
- **Datas** (`src/lib/dates.ts`): `YYYY-MM-DD` é data civil, lida como texto, nunca com
  `new Date(iso)`. `defaultLabel` e `clampDay` seguem as mesmas regras do backend.
- **Testes**: Vitest + Testing Library; mock só na fronteira HTTP, com MSW. Requisição sem
  handler falha o teste. `vitest-axe` para acessibilidade.
- **Mocks da API** (`src/test/`, FE-007): MSW nos testes (`server.ts`) e no navegador
  (`browser.ts`), com os mesmos handlers.
  - `handlers/<módulo>.ts`: um arquivo por módulo da API, registrado em `handlers/index.ts`. As
    respostas seguem os exemplos do backend: envelope `items`, `201` com corpo e `Location`, `204`
    sem corpo, erro `{ error: { code, message, details, request_id } }`. Token, workspace e papel
    são conferidos como no backend (`401`, `404 WORKSPACE_NOT_FOUND`, `403 FORBIDDEN`).
  - O corpo de `POST`/`PATCH` é validado com os schemas Zod dos formulários
    (`src/features/<área>/schemas.ts`); fora do schema, `400 VALIDATION_ERROR` com um `details`
    por campo.
  - `db.ts`: banco em memória (`POST` seguido de `GET` funciona), com `reset()` no `afterEach`.
    `setCycles([...])` troca os ciclos do workspace.
  - `factories.ts`: `makeCycle()`, `makeTransaction()`, `makeAccount()`, `makePlan()`… com os
    exemplos do backend e sobrescrita parcial. `mockId('cycle', 2)` monta os ids no padrão dos
    exemplos.
  - `errors.ts`: `errorOnce('POST', '/transactions', 409, 'CYCLE_CLOSED')` faz só a próxima
    chamada falhar (caminho relativo ao workspace, ou completo começando por `/v1`).
  - Cada issue de tela acrescenta os handlers dos endpoints que usa. Hoje existem auth, perfil,
    workspaces (M1 e M2), os ciclos da moldura (lista, detalhe e reabrir), lançamentos
    (`GET`/`POST`, o mínimo do teste do FE-007) as listas de contas, categorias e pessoas dos
    seletores (`handlers/registers.ts`, FE-006), o CRUD de contas (FE-020: cartão novo ganha
    fatura nos ciclos `open`/`planned`; recusas `DUPLICATE_NAME`, `account_has_transactions`,
    `account_has_active_installments` e `account_has_active_recurring`), o CRUD de categorias
    (FE-021: `DUPLICATE_CODE`, `max_depth`, `scope_in_use`, `archived_reference`; arquivar o pai
    arquiva as filhas; subcategoria sem cor devolve a do pai), o CRUD de pessoas (FE-022:
    `DUPLICATE_NAME`, `self_person`, `used_in_split_rule` e `DELETE ?dry_run=true`; o saldo sai das
    partes e dos acertos em `person-balances.ts`, o mesmo cálculo do checklist e do extrato: no
    seed, R$ 682,10 da Parceira e R$ 450,00 da Mãe), o CRUD de regras de divisão (FE-023:
    validações do BE-041, `usage`, `reapply_to_open_cycles` recalculando as partes dos
    lançamentos de ciclos não fechados, `rule_in_use` e `GET …/preview`) e as listas de
    parcelamentos e recorrentes, sem filtros.
