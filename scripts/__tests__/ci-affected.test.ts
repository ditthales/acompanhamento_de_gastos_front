import { globSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { affected, E2E_SPECS } from '../ci/affected.ts';

/** Um app pequeno, com um caso de cada tipo de import. */
const FILES: Record<string, string> = {
  'src/main.tsx': "import { App } from '@/app/App';",
  'src/app/App.tsx':
    "const page = () => import('@/features/pages/Page');\nimport '@/features/leaf/a';",
  'src/app/__tests__/App.test.tsx': "import { App } from '../App';",
  'src/i18n/pt-BR.ts': "import { base } from './pt-BR/base';\nimport { leaf } from './pt-BR/leaf';",
  'src/i18n/pt-BR/base.ts':
    "export const base = {\n  base: {\n    title: 'Base',\n  },\n} as const;",
  'src/i18n/pt-BR/leaf.ts': "export const leaf = {\n  leafTopic: {\n    x: 'x',\n  },\n} as const;",
  'src/i18n/__tests__/pt-BR.test.ts': "import { t } from '../pt-BR';",
  'src/lib/money.ts': '',
  'src/lib/__tests__/money.test.ts': "import { money } from '../money';",
  'src/lib/alone.ts': '',
  'src/lib/__tests__/alone.test.ts': "import { alone } from '../alone';",
  'src/components/Button.module.css': '',
  'src/components/Button.tsx': "import classes from './Button.module.css';",
  'src/features/base/api.ts': "import {\n  money,\n} from '@/lib/money';",
  'src/features/base/types.ts': 'export type T = 1;',
  'src/features/base/__tests__/base.test.tsx': "import { App } from '@/app/App';",
  'src/features/middle/index.ts': "export * from '../base/api';",
  'src/features/middle/__tests__/m.test.tsx': '',
  'src/features/pages/Page.tsx': "const m = await import('../middle');\nt('leafTopic.x');",
  'src/features/pages/__tests__/p.test.tsx': '',
  'src/features/typed/a.ts': "import type { T } from '../base/types';",
  'src/features/typed/__tests__/one.test.ts': "import { a } from '@/features/leaf/a';",
  'src/features/typed/__tests__/two.test.ts': '',
  'src/features/leaf/a.ts': "import { Button } from '@/components/Button';",
  'src/features/leaf/__tests__/l.test.ts': '',
  'src/test/server.ts': "import { handlers } from './handlers';",
  'src/test/handlers/index.ts': "import './base';\nimport './registers';\nimport './leaf';",
  'src/test/handlers/base.ts': "import { money } from '@/lib/money';",
  'src/test/handlers/leaf.ts': "import { base } from './base';",
  'src/test/handlers/registers.ts': '',
};
const ALWAYS = ['src/app/__tests__/', 'src/i18n/__tests__/'];
const modules = (...names: string[]) => names.map((name) => `src/features/${name}/`);

let root: string;
const tests = (...changed: string[]) => affected(changed, root).tests;
const expected = (...filters: string[]) => [...ALWAYS, ...filters].sort();

beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), 'affected-'));
  for (const [file, content] of Object.entries(FILES)) {
    mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
});
afterAll(() => rmSync(root, { recursive: true }));

describe('o que roda num PR para a dev (FE-185)', () => {
  it('módulo que só o app usa: ele, e o teste de outro que o importa', () => {
    expect(tests('src/features/leaf/a.ts')).toEqual(
      expected(...modules('leaf'), 'src/features/typed/__tests__/one.test.ts'),
    );
  });

  it('módulo usado por outros: todos no caminho, com index e import()', () => {
    expect(tests('src/features/base/api.ts')).toEqual(
      expected(...modules('base', 'middle', 'pages')),
    );
  });

  it('src/lib: quem usa, direta ou indiretamente, sem passar pela API simulada', () => {
    expect(tests('src/lib/money.ts')).toEqual(
      expected('src/lib/__tests__/money.test.ts', ...modules('base', 'middle', 'pages')),
    );
  });

  it('CSS de um componente: as telas que o usam', () => {
    expect(tests('src/components/Button.module.css')).toEqual(
      expected(...modules('leaf'), 'src/features/typed/__tests__/one.test.ts'),
    );
  });

  it('só os tipos mudaram: quem importa com `import type` não roda', () => {
    expect(tests('src/features/base/types.ts')).toEqual(expected(...modules('base')));
  });

  it('textos de um módulo: ele e as telas que os mostram', () => {
    expect(tests('src/i18n/pt-BR/base.ts')).toEqual(expected(...modules('base')));
    expect(tests('src/i18n/pt-BR/leaf.ts')).toEqual(expected(...modules('leaf', 'pages')));
  });

  it('API simulada: o módulo de mesmo nome e os das partes que a usam', () => {
    expect(tests('src/test/handlers/base.ts')).toEqual(expected(...modules('base', 'leaf')));
  });

  it('arquivo apagado: o módulo de onde saiu e quem ainda o importa', () => {
    expect(tests('src/features/middle/antigo.ts', 'src/features/sumiu/x.ts')).toEqual(
      expected(...modules('middle')),
    );
    rmSync(path.join(root, 'src/lib/alone.ts'));
    expect(tests('src/lib/alone.ts')).toEqual(expected('src/lib/__tests__/alone.test.ts'));
  });

  it('só um teste mudou: só ele; apagado, só os de sempre', () => {
    expect(tests('src/features/typed/__tests__/two.test.ts')).toEqual(
      expected('src/features/typed/__tests__/two.test.ts'),
    );
    expect(tests('src/features/typed/__tests__/antigo.test.ts')).toEqual(expected());
  });

  it.each(['README.md', 'e2e/helpers.ts', 'src/api/types.ts', 'public/robots.txt'])(
    '%s: só os de sempre',
    (file) => expect(tests(file)).toEqual(expected()),
  );

  it.each([
    'src/app/Layout.tsx',
    'src/i18n/pt-BR.ts',
    'src/i18n/pt-BR/common.ts',
    'src/test/db.ts',
    'src/test/handlers/index.ts',
    'package-lock.json',
    'vite.config.ts',
    'tsconfig.app.json',
    '.github/workflows/ci.yml',
    'scripts/ci/affected.ts',
    'novo.toml',
    'src/nova-pasta/x.ts',
  ])('%s: todos, mesmo junto de um módulo', (file) => {
    expect(affected(['src/features/leaf/a.ts', file], root)).toMatchObject({
      tests: null,
      shards: [1, 2, 3],
    });
  });

  it('sem lista, ou sem nenhum teste a escolher, roda todos', () => {
    expect(tests()).toBeNull();
    expect(affected(['README.md'], path.join(root, 'src/lib')).tests).toBeNull();
  });

  it('diz por que cada módulo roda', () => {
    expect(affected(['src/features/base/api.ts'], root).reasons).toEqual(
      expect.arrayContaining(['`base`: mudou.', '`middle`: usa `src/features/base/api.ts`.']),
    );
  });
});

describe('no app de verdade', () => {
  it('orçamentos: uma parte das telas, e sempre o app inteiro', () => {
    const { tests } = affected(['src/i18n/pt-BR/budgets.ts']);
    expect(tests).toContain('src/features/budgets/');
    expect(tests).toContain('src/app/__tests__/');
    expect(tests).not.toContain('src/features/reports/');
  });

  it('sessão: quase tudo, dividido em partes', () => {
    const { tests, shards } = affected(['src/features/auth/session.tsx']);
    expect(tests!.length).toBeGreaterThan(20);
    expect(shards).toEqual([1, 2, 3]);
  });
});

describe('E2E só do que mudou (FE-186)', () => {
  const MAIN = 'fluxo-principal';
  const INSTALLED = [MAIN, 'instalar', 'notificacao', 'sem-conexao'];
  const e2e = (...files: string[]) =>
    affected(files, root).e2e?.map((spec) => spec.slice('e2e/'.length, -'.spec.ts'.length));

  it.each<[string, string[]]>([
    ['README.md', []],
    ['src/features/budgets/__tests__/Budgets.test.tsx', []],
    ['src/test/db.ts', []],
    ['vitest.config.ts', []],
    ['src/features/budgets/api.ts', [MAIN]],
    ['src/components/Toast.tsx', [MAIN]],
    ['src/i18n/pt-BR/budgets.ts', [MAIN]],
    ['src/api/types.ts', [MAIN]],
    ['src/features/auth/session.tsx', ['chave-de-acesso', MAIN, 'varias-contas']],
    ['src/i18n/pt-BR/passkeys.ts', ['chave-de-acesso', MAIN, 'varias-contas']],
    ['src/features/settings/pages/SettingsPage.tsx', ['chave-de-acesso', MAIN, 'varias-contas']],
    ['src/features/notifications/lib/push.ts', [MAIN, 'notificacao']],
    ['src/lib/push-message.ts', [MAIN, 'notificacao']],
    ['src/features/offline/storage.ts', [MAIN, 'sem-conexao']],
    ['src/features/transactions/lib/outbox.ts', [MAIN, 'sem-conexao']],
    ['src/sw.ts', INSTALLED],
    ['public/manifest.webmanifest', INSTALLED],
    ['src/features/dashboard/components/InstallInvite.tsx', INSTALLED],
    // Parcelamento (installments) não é instalação.
    ['src/features/installments/lib/plan.ts', [MAIN]],
  ])('%s', (file, specs) => {
    expect(e2e('README.md', file)).toEqual(specs);
  });

  it.each([
    'src/app/app-update.ts',
    'src/api/client.ts',
    'src/main.tsx',
    'src/i18n/pt-BR.ts',
    'src/i18n/pt-BR/common.ts',
    'e2e/helpers.ts',
    'package.json',
    'vite.config.ts',
    'index.html',
    'playwright.config.ts',
    '.github/workflows/e2e.yml',
    'scripts/ci/affected.ts',
    'novo.toml',
  ])('%s: todos', (file) => {
    expect(affected(['src/features/budgets/api.ts', file], root).e2e).toBeNull();
  });

  it('sem a lista do que mudou: todos', () => {
    expect(affected([], root).e2e).toBeNull();
  });

  it('todo arquivo do E2E tem lugar na tabela, e a tabela não cita um que não existe', () => {
    const listed = new Set(['e2e/fluxo-principal.spec.ts', ...E2E_SPECS.flatMap((e) => e.specs)]);
    expect([...listed].sort()).toEqual(globSync('e2e/*.spec.ts').sort());
  });
});
