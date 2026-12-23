import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/api/errors';
import { apiUrl } from '@/test/handlers';
import { server } from '@/test/server';
import {
  createErrorReporter,
  errorReporter,
  MAX_REPORTS,
  scrubMessage,
  scrubRoute,
  stackFrames,
  type ClientError,
} from '../report-error';

const ID = '3f2b8c1e-5d47-4c1a-9f0e-7a6b5c4d3e2f';

let bodies: ClientError[];
let authorizations: (string | null)[];
let stop = () => {};

beforeEach(() => {
  bodies = [];
  authorizations = [];
  server.use(
    http.post(apiUrl('/v1/client-errors'), async ({ request }) => {
      authorizations.push(request.headers.get('Authorization'));
      bodies.push((await request.json()) as ClientError);
      return new HttpResponse(null, { status: 204 });
    }),
  );
  window.history.replaceState(null, '', `/ciclos/${ID}/lancamentos?q=mercado#token=abc`);
});
afterEach(() => {
  stop();
  sessionStorage.clear();
});

const create = (enabled = true) =>
  createErrorReporter({ enabled, apiUrl: 'http://api.test', release: 'abc123' });

/** Espera os envios em andamento chegarem ao mock. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

function errorWithStack(message: string, stack: string) {
  const error = new Error(message);
  error.stack = stack;
  return error;
}

describe('origens (FE-115)', () => {
  it('erro de tela: mensagem, pilha, rota sem ids e versão', async () => {
    const sent = vi.spyOn(window, 'fetch');
    create().report(
      errorWithStack(
        'quebrou',
        `Error: quebrou\n    at Checklist (https://app.exemplo.com/assets/index-3f48a2bb.js:1:2345)`,
      ),
    );
    await vi.waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({
      message: 'Error: quebrou',
      stack: 'at Checklist (/assets/index-3f48a2bb.js:1:2345)',
      route: '/ciclos/:id/lancamentos',
      release: 'abc123',
    });
    expect(authorizations).toEqual([null]);
    // O mock não preserva estas opções no `Request`.
    expect(sent.mock.calls[0]![1]).toMatchObject({ credentials: 'omit', keepalive: true });
  });

  it('window.onerror e promessa rejeitada, até desligar', async () => {
    stop = create().listen();
    window.dispatchEvent(new ErrorEvent('error', { error: new TypeError('no evento') }));
    const rejection = Object.assign(new Event('unhandledrejection'), {
      reason: new RangeError('na promessa'),
    });
    window.dispatchEvent(rejection);
    await vi.waitFor(() =>
      expect(bodies.map((b) => b.message).sort()).toEqual([
        'RangeError: na promessa',
        'TypeError: no evento',
      ]),
    );
    stop();
    window.dispatchEvent(
      Object.assign(new Event('unhandledrejection'), { reason: new Error('depois') }),
    );
    await settle();
    expect(bodies).toHaveLength(2);
  });

  it('5xx da API leva o código da requisição, sem a mensagem do servidor', async () => {
    create().report(
      new ApiError({ status: 500, code: 'INTERNAL', message: 'algo', requestId: 'req-123' }),
    );
    await vi.waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ message: 'ApiError: 500 INTERNAL', request_id: 'req-123' });
  });

  it('valor que não é Error: manda só o tipo', async () => {
    create().report('mercado do mês, R$ 120,00');
    await vi.waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]!.message).toBe('Valor lançado que não é Error: string');
  });
});

describe('dados da pessoa ficam de fora (FE-115)', () => {
  it.each([
    [
      "Cannot read properties of undefined (reading 'name')",
      "Cannot read properties of undefined (reading 'name')",
    ],
    [
      'Unexpected token \'M\', "Mercado do mês" is not valid JSON',
      "Unexpected token 'M', [texto] is not valid JSON",
    ],
    ["valor 'Mercado do mês' inválido", 'valor [texto] inválido'],
    ['saldo de R$ -1.234,56 em 2026-12-23', 'saldo de R$ [número] em [número]'],
    ['conta ana.souza+x@exemplo.com.br não existe', 'conta [email] não existe'],
    [`não achei ${ID}`, 'não achei [código]'],
    ['falhou em https://app.exemplo.com/pessoas?q=mae#token=abc', 'falhou em [url]'],
    [
      'Minified React error #418; visit https://react.dev/errors/418?args[]=Mercado for',
      'Minified React error #418; visit react.dev/errors/418 for',
    ],
  ])('mensagem: %s', (message, expected) => {
    expect(scrubMessage(message)).toBe(expected);
  });

  it.each([
    ['/', '/'],
    ['/cadastros/contas', '/cadastros/contas'],
    [`/ciclos/${ID}/lancamentos?q=mercado`, '/ciclos/:id/lancamentos'],
    ['/pessoas/42#x', '/pessoas/:id'],
    ['/pessoas/M%C3%A3e', '/pessoas/:id'],
  ])('rota: %s', (path, expected) => {
    expect(scrubRoute(path)).toBe(expected);
  });

  it('pilha: só as linhas de código, sem a mensagem nem o endereço da página', () => {
    const chrome = `Error: "Mercado"\nde R$ 12,34\n    at a (https://app.exemplo.com/assets/x-1.js:1:2)\n    at https://app.exemplo.com/pessoas/${ID}?q=mae:3:4`;
    expect(stackFrames(chrome)).toBe('at a (/assets/x-1.js:1:2)\nat /pessoas/:id:3:4');
    const firefox = 'a@https://app.exemplo.com/assets/x-1.js:1:2\n';
    expect(stackFrames(firefox)).toBe('a@/assets/x-1.js:1:2');
    expect(stackFrames(undefined)).toBeUndefined();
  });

  it('cabe nos 8 KB do servidor', async () => {
    const frames = Array.from(
      { length: 500 },
      (_, i) => `    at f${i} (https://a/assets/x.js:1:${i})`,
    );
    create().report(errorWithStack('ã '.repeat(5_000), `Error\n${frames.join('\n')}`));
    await vi.waitFor(() => expect(bodies).toHaveLength(1));
    expect(new TextEncoder().encode(JSON.stringify(bodies[0])).length).toBeLessThan(8 * 1024);
  });
});

it.each<[string, unknown]>([
  ['rede', new ApiError({ status: 0, code: 'NETWORK', message: 'x' })],
  ['4xx', new ApiError({ status: 422, code: 'BUSINESS_RULE', message: 'x' })],
  ['fetch sem resposta', new TypeError('Failed to fetch')],
  ['pedido cancelado', new DOMException('x', 'AbortError')],
  ['versão antiga', new TypeError('Failed to fetch dynamically imported module: https://a/b.js')],
  ['script de fora', new Error('Script error.')],
  [
    'extensão',
    errorWithStack('x', 'Error: x\n    at a (chrome-extension://abcdef/content.js:1:2)'),
  ],
])('não envia: %s', async (_, error) => {
  create().report(error);
  await settle();
  expect(bodies).toHaveLength(0);
});

describe('repetição e limite (FE-115)', () => {
  it('o mesmo erro vai uma vez por sessão, mesmo depois de recarregar', async () => {
    const error = () => errorWithStack('igual', 'Error: igual\n at a (https://a/assets/x.js:1:2)');
    const reporter = create();
    reporter.report(error());
    reporter.report(error());
    create().report(error());
    await settle();
    expect(bodies).toHaveLength(1);
  });

  it(`no máximo ${MAX_REPORTS} por sessão, também com o sessionStorage bloqueado`, async () => {
    const reporter = create();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('bloqueado', 'SecurityError');
    });
    for (const letter of 'abcdefghijklmno') reporter.report(new Error(`erro ${letter}`));
    await settle();
    expect(bodies).toHaveLength(MAX_REPORTS);
  });
});

it('falha no envio é ignorada, sem laço', async () => {
  let calls = 0;
  server.use(
    http.post(apiUrl('/v1/client-errors'), () => {
      calls += 1;
      return HttpResponse.error();
    }),
  );
  const reporter = create();
  stop = reporter.listen();
  reporter.report(new Error('x'));
  await settle();
  expect(calls).toBe(1);

  vi.spyOn(window, 'fetch').mockImplementation(() => {
    throw new Error('sem fetch');
  });
  expect(() => reporter.report(new Error('y'))).not.toThrow();
});

it('desligado em desenvolvimento e teste', async () => {
  errorReporter.report(new Error('x'));
  create(false).report(new Error('y'));
  await settle();
  expect(bodies).toHaveLength(0);
});
