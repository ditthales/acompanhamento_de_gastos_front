/**
 * Quais testes um PR para a `dev` precisa rodar, pelos arquivos que ele muda (FE-185, FE-186, D-059). Nos outros
 * casos, o CI roda tudo. Roda direto no Node, antes do `npm ci`: nada de pacotes aqui.
 *
 * Uso: git diff --name-only --no-renames HEAD^1 HEAD | node scripts/ci/affected.ts
 * Saída, no formato do `$GITHUB_OUTPUT`:
 *   tests=<filtros para o Vitest, separados por espaço; vazio = todos>
 *   shards=<partes em que o CI divide os testes, como [1,2,3]>
 *   e2e=all|none|<arquivos do Playwright, separados por espaço>
 */
import { appendFileSync, existsSync, globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

type Patterns = readonly RegExp[];
const matches = (file: string, patterns: Patterns) => patterns.some((p) => p.test(file));

const MODULE = /^src\/features\/([^/]+)\//;
const HANDLER = /^src\/test\/handlers\/([^/]+)\.ts$/;
const TEXTS = /^src\/i18n\/pt-BR\/([^/]+)\.ts$/;
const TEST_FILE = /^(src|scripts)\/.+\.test\.tsx?$/;

/** O que todas as telas ou todos os testes usam: muda, roda a suíte inteira. */
const ALL_TESTS: Patterns = [
  /^\.github\//,
  /^scripts\/ci\//,
  /^package(-lock)?\.json$/,
  /^tsconfig.*\.json$/,
  /^(vite\.config\.ts|vitest\.config\.ts|postcss\.config\.cjs|\.nvmrc)$/,
  /^src\/app\//,
  /^src\/i18n\/pt-BR(\/common)?\.ts$/,
  /^src\/test\/(?!handlers\/)/,
  /^src\/test\/handlers\/(index|shared)\.ts$/,
];

/** Nada a rodar além dos testes de sempre (`ALWAYS`) e do que é conferido inteiro: lint, tipos e build. */
const NO_TESTS: Patterns = [
  /\.md$/,
  /^e2e\//,
  /^scripts\/[^/]+\.ts$/,
  /^(playwright\.config\.ts|eslint\.config\.js)$/,
  /^\.(env\.example|gitignore|prettierignore|prettierrc)$/,
  // `scripts/__tests__` e `src/app/__tests__` leem a página e o manifesto.
  /^(public\/|index\.html$)/,
  // Só tipos.
  /^(openapi\.json|src\/api\/types\.ts)$/,
];

/** Conhecidos pelo caminho ou por quem os importa. */
const BY_IMPORT: Patterns = [
  /^src\/(api|assets|components|features|lib)\//,
  /^src\/[^/]+\.tsx?$/,
  HANDLER,
  TEXTS,
];

/** Rodam em todo PR: abrem o app inteiro e conferem o que é de todos. */
const ALWAYS = [
  'scripts/__tests__/',
  'src/__tests__/',
  'src/app/__tests__/',
  'src/i18n/__tests__/',
  'src/test/__tests__/',
];

/**
 * Importam quase tudo ou são importados por todos os testes: seguir por eles marcaria a suíte inteira.
 * `src/app/` é coberto pelos testes de sempre, e a API simulada não é código do app.
 */
const HUBS: Patterns = [
  /^src\/app\//,
  /^src\/test\//,
  /^src\/main\.tsx$/,
  /^src\/i18n\/pt-BR\.ts$/,
];

/** Partes da API simulada que não têm o nome de um módulo. As outras são do módulo de mesmo nome. */
const HANDLER_MODULES: Record<string, string[]> = {
  'cycle-views': ['cycles', 'dashboard'],
  me: ['auth', 'settings'],
  oauth: ['agents'],
  push: ['notifications'],
  registers: ['accounts', 'categories', 'people', 'split-rules'],
  workspaces: ['workspace'],
};

/** Percorre todas as telas contra a API de verdade: roda em qualquer mudança no app. */
const E2E_MAIN = 'e2e/fluxo-principal.spec.ts';

/** O que mais roda no E2E quando muda cada parte. Todo arquivo `e2e/*.spec.ts` precisa estar aqui. */
export const E2E_SPECS: readonly { when: RegExp; specs: readonly string[] }[] = [
  // As chaves de acesso e as contas do aparelho também aparecem em Configurações.
  {
    when: /^src\/(features|i18n\/pt-BR)\/(auth|passkeys|settings)[/.]/,
    specs: ['e2e/chave-de-acesso.spec.ts', 'e2e/varias-contas.spec.ts'],
  },
  {
    when: /^src\/((features|i18n\/pt-BR)\/notifications[/.]|lib\/(push-message|app-badge)\.ts$)/,
    specs: ['e2e/notificacao.spec.ts'],
  },
  // O app instalado e sem internet, com os lançamentos à espera do envio.
  {
    when: /^src\/(features\/(offline|transactions)\/|i18n\/pt-BR\/transactions\.ts$)/,
    specs: ['e2e/sem-conexao.spec.ts'],
  },
  {
    when: /^(src\/sw\.ts$|public\/|src\/lib\/(install|standalone|storage)\.ts$|src\/features\/\w+\/(\w+\/)?install(?!ment))/i,
    specs: ['e2e/instalar.spec.ts', 'e2e/notificacao.spec.ts', 'e2e/sem-conexao.spec.ts'],
  },
];

/** Não entram no app publicado: nada a conferir de ponta a ponta. */
const NO_E2E: Patterns = [
  /\.md$/,
  /\/__tests__\//,
  TEST_FILE,
  /^src\/test\//,
  /^scripts\/[^/]+\.ts$/,
  /^(vitest\.config\.ts|eslint\.config\.js|openapi\.json)$/,
  /^\.(env\.example|gitignore|prettierignore|prettierrc)$/,
];

/** Mudança numa tela. Qualquer outro arquivo, como `src/app/` ou uma dependência, roda o E2E inteiro. */
const SCREENS: Patterns = [
  /^src\/(assets|components|features|lib)\//,
  /^src\/i18n\/pt-BR\/(?!common\.ts$)/,
  /^src\/(sw|api\/types)\.ts$/,
  /^public\//,
];

/** Até aqui, uma máquina dá conta. É a parte de cada uma quando a suíte inteira se divide em três. */
const FILES_PER_SHARD = 45;

export interface Affected {
  /** Filtros para o Vitest. `null`: todos os testes. */
  tests: string[] | null;
  shards: number[];
  /** Arquivos do Playwright. `null`: todos. Lista vazia: nenhum. */
  e2e: string[] | null;
  /** Por que cada parte roda, para o resumo da execução. */
  reasons: string[];
}

const posix = (file: string) => file.replaceAll('\\', '/');
const glob = (pattern: string | string[], root: string) =>
  globSync(pattern, { cwd: root }).map(posix).sort();

/** Arquivo → quem o importa. `import type` não conta: some na compilação e é conferido pelo typecheck. */
export function importers(root: string): Map<string, Set<string>> {
  const graph = new Map<string, Set<string>>();
  const files = glob('src/**/*.{ts,tsx}', root);
  const known = new Set(files);
  for (const file of files) {
    const source = readFileSync(path.join(root, file), 'utf8');
    const specifiers = source.matchAll(
      /(?:^|\n)\s*(?:import|export)\s+(?!type\b)(?:[^;'"]*?\bfrom\s+)?['"]((?:\.|@\/)[^'"]+)['"]|\bimport\(\s*['"]((?:\.|@\/)[^'"]+)['"]/g,
    );
    for (const [, fixed, dynamic] of specifiers) {
      const specifier = (fixed ?? dynamic) as string;
      const target = specifier.startsWith('@/')
        ? `src/${specifier.slice(2)}`
        : path.posix.join(path.posix.dirname(file), specifier);
      const found = [target, `${target}.ts`, `${target}.tsx`, `${target}/index.ts`].filter((f) =>
        known.has(f),
      );
      // Apagado, ou que não é código (CSS, imagem): qualquer extensão que o arquivo possa ter.
      const names = found.length > 0 ? found : [target, `${target}.ts`, `${target}.tsx`];
      for (const name of names) {
        if (!graph.has(name)) graph.set(name, new Set());
        graph.get(name)?.add(file);
      }
    }
  }
  return graph;
}

/** Quem mostra os textos de um arquivo: o código com `'assunto.…'` de um assunto que está nele. */
function textUsers(file: string, root: string): string[] {
  if (!existsSync(path.join(root, file))) return [];
  const source = readFileSync(path.join(root, file), 'utf8');
  const topics = [...source.matchAll(/^ {2}(\w+): \{/gm)].map((m) => m[1]);
  if (topics.length === 0) return [];
  const key = new RegExp(`['"\`](?:${topics.join('|')})\\.`);
  return glob('src/**/*.{ts,tsx}', root).filter(
    (f) =>
      f !== 'src/api/types.ts' &&
      !matches(f, HUBS) &&
      !f.startsWith('src/i18n/') &&
      !f.includes('/__tests__/') &&
      key.test(readFileSync(path.join(root, f), 'utf8')),
  );
}

function affectedE2e(files: readonly string[]): Affected['e2e'] {
  const shipped = files.filter((f) => !matches(f, NO_E2E));
  if (files.length === 0 || shipped.some((f) => !matches(f, SCREENS))) return null;
  if (shipped.length === 0) return [];
  const extra = E2E_SPECS.filter(({ when }) => shipped.some((f) => when.test(f)));
  return [...new Set([E2E_MAIN, ...extra.flatMap(({ specs }) => specs)])].sort();
}

export function affected(files: readonly string[], root = ROOT): Affected {
  return { ...affectedTests(files, root), e2e: affectedE2e(files) };
}

function affectedTests(files: readonly string[], root: string): Omit<Affected, 'e2e'> {
  const all = (reason: string): Omit<Affected, 'e2e'> => ({
    tests: null,
    shards: [1, 2, 3],
    reasons: [`Todos os testes: ${reason}.`],
  });
  if (files.length === 0) return all('sem a lista do que mudou');
  for (const file of files) {
    if (matches(file, NO_TESTS) || TEST_FILE.test(file)) continue;
    if (matches(file, ALL_TESTS)) return all(`\`${file}\` é usado por todos`);
    if (!matches(file, BY_IMPORT)) return all(`nenhuma regra conhece \`${file}\``);
  }

  const modules = new Map<string, string>();
  const single = new Set<string>();
  const graph = importers(root);
  const seen = new Set<string>();
  const queue: string[] = [];
  const addModule = (module: string, reason: string) => {
    if (!modules.has(module)) modules.set(module, reason);
  };
  const visit = (file: string, reason: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    if (TEST_FILE.test(file)) {
      single.add(file);
      return;
    }
    const module = MODULE.exec(file)?.[1];
    if (module) addModule(module, reason);
    queue.push(file);
  };

  for (const file of files) {
    if (matches(file, NO_TESTS)) continue;
    const handler = HANDLER.exec(file)?.[1];
    const texts = TEXTS.exec(file)?.[1];
    if (handler) {
      const names = [handler];
      for (const importer of graph.get(file) ?? []) {
        const name = HANDLER.exec(importer)?.[1];
        if (name && name !== 'index') names.push(name);
        if (TEST_FILE.test(importer)) single.add(importer);
      }
      for (const name of names)
        for (const module of HANDLER_MODULES[name] ?? [name]) addModule(module, `usa \`${file}\``);
    } else if (texts) {
      addModule(texts, 'os textos mudaram');
      for (const user of textUsers(file, root)) visit(user, `usa textos de \`${file}\``);
    } else {
      visit(file, 'mudou');
    }
  }
  for (let file = queue.shift(); file !== undefined; file = queue.shift())
    for (const importer of graph.get(file) ?? [])
      if (!matches(importer, HUBS) || TEST_FILE.test(importer)) visit(importer, `usa \`${file}\``);

  const folders = [
    ...ALWAYS,
    ...[...modules.keys()].map((module) => `src/features/${module}/`),
  ].filter((folder) => existsSync(path.join(root, folder)));
  const tests = [
    ...folders,
    ...[...single].filter(
      (f) => !folders.some((folder) => f.startsWith(folder)) && existsSync(path.join(root, f)),
    ),
  ].sort();
  const count = glob(['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts'], root).filter((f) =>
    tests.some((filter) => f.includes(filter)),
  ).length;
  // Sem nenhum filtro, o Vitest rodaria tudo numa parte só.
  if (tests.length === 0) return all('nenhum teste escolhido');
  return {
    tests,
    shards: count > FILES_PER_SHARD ? [1, 2, 3] : [1],
    reasons: [
      `${count} arquivos de teste. Os de sempre: ${ALWAYS.map((f) => `\`${f}\``).join(', ')}.`,
      ...[...modules].map(([module, reason]) => `\`${module}\`: ${reason}.`).sort(),
    ],
  };
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { tests, shards, e2e, reasons } = affected(
    readFileSync(0, 'utf8').split('\n').filter(Boolean),
  );
  const specs = e2e === null ? 'all' : e2e.join(' ') || 'none';
  console.log(`tests=${tests?.join(' ') ?? ''}\nshards=${JSON.stringify(shards)}\ne2e=${specs}`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `\n### O que testar\n\n${[...reasons, `E2E: \`${specs}\`.`].map((line) => `- ${line}\n`).join('')}`,
    );
  }
}
